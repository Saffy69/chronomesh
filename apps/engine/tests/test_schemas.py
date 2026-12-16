"""Unit tests verifying canonical Pydantic v2 domain and SSE schemas."""

from __future__ import annotations

import hashlib

import pytest
from pydantic import ValidationError

from app.schemas import (
    BranchKind,
    BranchOutcome,
    BreakerEvent,
    BreakerReason,
    ChaosFaultConfig,
    ChaosFaultType,
    GuardrailPolicy,
    NodeStatus,
    OracleCheckResult,
    OracleScorecard,
    PolicyType,
    StateSnapshot,
    StreamEvent,
    StreamEventType,
    TelemetryMetrics,
    ToolCallRecord,
    ToolResultRecord,
)


def _sha256(seed: str) -> str:
    return hashlib.sha256(seed.encode("utf-8")).hexdigest()


def test_state_snapshot_is_frozen_and_roundtrips() -> None:
    """StateSnapshot must be immutable and survive JSON serialization cleanly."""
    snap = StateSnapshot(
        snapshot_id="snap_001",
        content_hash=_sha256("snap_001"),
        run_id="run_001",
        parent_snapshot_id=None,
        branch_id="main",
        branch_kind=BranchKind.MAIN,
        step_index=0,
        node_id="triage_invoice",
        agent_role="FinOps Triage Agent",
        model_id="gemini-2.5-flash",
        status=NodeStatus.HEALTHY,
        messages=[{"role": "user", "content": "Refund invoice INV-9021"}],
        memory_state={"invoice_id": "INV-9021", "amount_cents": 4999},
        tool_call=ToolCallRecord(
            tool_name="lookup_invoice",
            raw_args={"invoice_id": "INV-9021"},
            normalized_args={"invoice_id": "INV-9021"},
        ),
        tool_result=ToolResultRecord(
            ok=True,
            status_code=200,
            payload={"amount_cents": 4999, "currency": "usd"},
            latency_ms=42.5,
        ),
        telemetry=TelemetryMetrics(
            input_tokens=180,
            output_tokens=64,
            cost_usd=0.0004,
            latency_ms=310.2,
        ),
    )

    with pytest.raises(ValidationError):
        snap.status = NodeStatus.FAILED  # type: ignore[misc]

    restored = StateSnapshot.model_validate_json(snap.model_dump_json())
    assert restored == snap


def test_state_snapshot_rejects_short_content_hash() -> None:
    """Content hashes must be full 64-character SHA-256 hex digests."""
    with pytest.raises(ValidationError):
        StateSnapshot(
            snapshot_id="snap_bad",
            content_hash="deadbeef",
            run_id="run_001",
            step_index=0,
            node_id="node_a",
            agent_role="Agent",
        )


def test_healing_and_sse_contracts_validate_strictly() -> None:
    """BreakerEvent, OracleScorecard, GuardrailPolicy, and StreamEvent validate cleanly."""
    chaos = ChaosFaultConfig(
        enabled_faults=[ChaosFaultType.SCHEMA_DRIFT, ChaosFaultType.HTTP_429_STORM],
        target_node_id="stripe_refund",
    )
    assert len(chaos.enabled_faults) == 2

    breaker = BreakerEvent(
        breaker_id="brk_01",
        run_id="run_001",
        snapshot_id="snap_002",
        node_id="stripe_refund",
        reason=BreakerReason.SCHEMA_VIOLATION,
        invariant_name="stripe_amount_cents_integer",
        diagnostic_summary="Expected integer `amount_cents`, received float `amount=49.99`",
        observed_value={"amount": 49.99},
        expected_contract={"amount_cents": "int > 0"},
        recommended_rewind_depth=1,
    )
    assert breaker.recommended_rewind_depth == 1

    scorecard = OracleScorecard(
        branch_id="fork_a",
        strategy_name="SchemaAndPayloadAdapter",
        snapshot_id="snap_002_a",
        schema_valid=True,
        invariants_passed=True,
        dry_run_passed=True,
        checks=[
            OracleCheckResult(
                check_name="pydantic_contract",
                category="schema",
                passed=True,
                detail="Payload matches StripeRefundV2 schema",
            ),
            OracleCheckResult(
                check_name="refund_cap_invariant",
                category="invariant",
                passed=True,
                detail="4999 <= 4999 cents",
            ),
        ],
        latency_ms=145.0,
        cost_usd=0.0008,
        pareto_score=0.94,
        outcome=BranchOutcome.PROMOTED,
    )
    assert scorecard.outcome is BranchOutcome.PROMOTED

    policy = GuardrailPolicy(
        policy_id="pol_stripe_cents_v1",
        scenario_id="finops_refund",
        target_node_id="stripe_refund",
        policy_type=PolicyType.PRE_TOOL_ADAPTER,
        name="Coerce Stripe Refund Dollars to Integer Cents",
        description="Automatically converts float `amount` to integer `amount_cents`.",
        rule_spec={"rename_and_scale": {"from": "amount", "to": "amount_cents", "multiplier": 100}},
        source_run_id="run_001",
        source_breaker_reason=BreakerReason.SCHEMA_VIOLATION,
    )
    assert policy.enabled is True

    sse = StreamEvent(
        event_id="evt_001",
        run_id="run_001",
        event_type=StreamEventType.POLICY_PATCHED,
        branch_id="fork_a",
        snapshot_id="snap_002_a",
        payload={"policy_id": policy.policy_id},
    )
    with pytest.raises(ValidationError):
        sse.branch_id = "mutated"  # type: ignore[misc]
    assert StreamEvent.model_validate_json(sse.model_dump_json()) == sse
