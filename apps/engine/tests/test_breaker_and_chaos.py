"""Unit tests for deterministic CircuitBreaker checks and 4-mode ChaosFaultProxy."""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.core.breaker import (
    BudgetCeiling,
    CircuitBreaker,
    InvariantResult,
    ToolSchemaContract,
)
from app.core.chaos import ChaosFaultProxy, SchemaDriftSpec
from app.core.snapshot import build_snapshot
from app.schemas import (
    BreakerReason,
    ChaosFaultConfig,
    ChaosFaultType,
    GuardrailPolicy,
    PolicyType,
    StateSnapshot,
    TelemetryMetrics,
    ToolCallRecord,
    ToolResultRecord,
)


class RefundArgs(BaseModel):
    order_id: str
    amount_cents: int = Field(gt=0)


def test_breaker_trips_on_pydantic_tool_schema_violation() -> None:
    breaker = CircuitBreaker(
        tool_contracts={
            "issue_refund": ToolSchemaContract(
                tool_name="issue_refund",
                args_model=RefundArgs,
            )
        }
    )
    snap = build_snapshot(
        run_id="run_schema",
        node_id="refund_exec",
        agent_role="executor",
        step_index=1,
        tool_call=ToolCallRecord(
            tool_name="issue_refund",
            raw_args={"order_id": "ord_1", "amount": 49.99},
            normalized_args={"order_id": "ord_1", "amount": 49.99},
        ),
    )

    event = breaker.evaluate(snap)
    assert event is not None
    assert event.reason == BreakerReason.SCHEMA_VIOLATION
    assert event.invariant_name == "tool_args_schema:issue_refund"
    assert event.snapshot_id == snap.snapshot_id


def test_breaker_trips_on_semantic_retry_loop_with_reordered_keys() -> None:
    breaker = CircuitBreaker(loop_window=4, max_identical_tool_calls=2)
    prior = build_snapshot(
        run_id="run_loop",
        node_id="lookup",
        agent_role="researcher",
        step_index=0,
        tool_call=ToolCallRecord(
            tool_name="query_logs",
            raw_args={"service": "payments", "window_m": 15},
            normalized_args={"service": "payments", "window_m": 15},
        ),
    )
    current = build_snapshot(
        run_id="run_loop",
        node_id="lookup",
        agent_role="researcher",
        step_index=1,
        tool_call=ToolCallRecord(
            tool_name="query_logs",
            raw_args={"window_m": 15, "service": "payments"},
            normalized_args={"window_m": 15, "service": "payments"},
        ),
    )

    event = breaker.evaluate(current, history=[prior])
    assert event is not None
    assert event.reason == BreakerReason.SEMANTIC_LOOP
    assert event.recommended_rewind_depth == 2


def test_breaker_enforces_context_cost_and_latency_budgets() -> None:
    breaker = CircuitBreaker(
        budget=BudgetCeiling(
            max_context_tokens=2_000,
            max_cost_usd=0.05,
            max_latency_ms=1_500.0,
        )
    )

    overflow_snap = build_snapshot(
        run_id="run_budget",
        node_id="triage",
        agent_role="sre",
        step_index=0,
        telemetry=TelemetryMetrics(input_tokens=40_000, output_tokens=100, cost_usd=0.01),
    )
    overflow_event = breaker.evaluate(overflow_snap)
    assert overflow_event is not None
    assert overflow_event.reason == BreakerReason.CONTEXT_OVERFLOW

    cost_snap = build_snapshot(
        run_id="run_budget",
        node_id="triage",
        agent_role="sre",
        step_index=1,
        telemetry=TelemetryMetrics(input_tokens=500, cost_usd=0.03, latency_ms=200.0),
    )
    cost_event = breaker.evaluate(cost_snap, cumulative_cost_usd=0.03)
    assert cost_event is not None
    assert cost_event.reason == BreakerReason.BUDGET_EXCEEDED

    latency_snap = build_snapshot(
        run_id="run_budget",
        node_id="triage",
        agent_role="sre",
        step_index=2,
        telemetry=TelemetryMetrics(input_tokens=500, cost_usd=0.01, latency_ms=900.0),
    )
    latency_event = breaker.evaluate(latency_snap, cumulative_latency_ms=800.0)
    assert latency_event is not None
    assert latency_event.reason == BreakerReason.LATENCY_TIMEOUT


def test_breaker_evaluates_node_specific_domain_invariants() -> None:
    def no_double_refund(snap: StateSnapshot) -> InvariantResult:
        count = int(snap.memory_state.get("refund_count", 0))
        return InvariantResult(
            passed=count <= 1,
            invariant_name="single_refund_per_order",
            detail=f"Order refunded {count} times; maximum allowed is 1",
            observed_value={"refund_count": count},
            expected_contract={"max_refund_count": 1},
            recommended_rewind_depth=1,
        )

    breaker = CircuitBreaker(node_invariants={"refund_exec": [no_double_refund]})
    snap = build_snapshot(
        run_id="run_inv",
        node_id="refund_exec",
        agent_role="executor",
        step_index=2,
        memory_state={"refund_count": 2},
        tool_result=ToolResultRecord(ok=True, status_code=200, payload={"status": "ok"}),
    )

    event = breaker.evaluate(snap)
    assert event is not None
    assert event.reason == BreakerReason.INVARIANT_VIOLATION
    assert event.invariant_name == "single_refund_per_order"


def test_chaos_proxy_all_four_fault_modes_and_policy_bypass() -> None:
    # 1. Schema Drift
    drift_proxy = ChaosFaultProxy(
        ChaosFaultConfig(
            enabled_faults=[ChaosFaultType.SCHEMA_DRIFT],
            target_node_id="refund_exec",
        ),
        schema_drift=SchemaDriftSpec(legacy_field="amount", expected_field="amount_cents"),
    )
    drift_hit = drift_proxy.intercept_tool_call(
        node_id="refund_exec",
        tool_name="stripe_refund",
        args={"order_id": "ord_9", "amount": 19.50},
    )
    assert drift_hit.injected is True
    assert drift_hit.tool_result is not None
    assert drift_hit.tool_result.status_code == 422

    adapter_policy = GuardrailPolicy(
        policy_id="pol_adapter_1",
        scenario_id="finops_refund",
        target_node_id="refund_exec",
        policy_type=PolicyType.PRE_TOOL_ADAPTER,
        name="Convert amount to amount_cents",
        description="Adapts legacy float amount to integer cents before tool call.",
        rule_spec={"rename": {"amount": "amount_cents"}, "scale": 100},
    )
    drift_bypass = drift_proxy.intercept_tool_call(
        node_id="refund_exec",
        tool_name="stripe_refund",
        args={"order_id": "ord_9", "amount": 19.50},
        active_policies=[adapter_policy],
    )
    assert drift_bypass.injected is False
    assert drift_bypass.bypassed_by_policy_id == "pol_adapter_1"

    # 2. HTTP 429 Storm
    storm_proxy = ChaosFaultProxy(
        ChaosFaultConfig(enabled_faults=[ChaosFaultType.HTTP_429_STORM])
    )
    storm_hit = storm_proxy.intercept_tool_call(
        node_id="triage_llm",
        tool_name="incident_summarizer",
        args={"incident_id": "inc_42"},
        model_id="gemini-2.5-pro",
    )
    assert storm_hit.injected is True
    assert storm_hit.tool_result is not None
    assert storm_hit.tool_result.status_code == 429

    # 3. Context Poisoning (~40K tokens)
    poison_proxy = ChaosFaultProxy(
        ChaosFaultConfig(enabled_faults=[ChaosFaultType.CONTEXT_POISONING])
    )
    poison_hit = poison_proxy.intercept_context(node_id="log_ingest")
    assert poison_hit.injected is True
    assert poison_hit.poisoned_text is not None
    assert poison_hit.estimated_tokens >= 39_000

    compaction_policy = GuardrailPolicy(
        policy_id="pol_compact_1",
        scenario_id="sre_triage",
        target_node_id="log_ingest",
        policy_type=PolicyType.CONTEXT_COMPACTION,
        name="Strip kube-proxy reset noise",
        description="Compacts repetitive transient reset lines before LLM context.",
    )
    poison_bypass = poison_proxy.intercept_context(
        node_id="log_ingest",
        active_policies=[compaction_policy],
    )
    assert poison_bypass.injected is False
    assert poison_bypass.bypassed_by_policy_id == "pol_compact_1"
    assert poison_bypass.estimated_tokens < 100

    # 4. Idempotency Race
    race_proxy = ChaosFaultProxy(
        ChaosFaultConfig(enabled_faults=[ChaosFaultType.IDEMPOTENCY_RACE])
    )
    race_hit = race_proxy.intercept_tool_call(
        node_id="refund_exec",
        tool_name="stripe_refund",
        args={"order_id": "ord_9", "amount_cents": 1950},
    )
    assert race_hit.injected is True
    assert race_hit.tool_result is not None
    assert race_hit.tool_result.status_code == 409
