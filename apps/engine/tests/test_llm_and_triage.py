"""Unit tests for MultiModelRouter and RootCauseTriage (Day 3 Phases 1-2)."""

from __future__ import annotations

import pytest

from app.core.llm import (
    LLMProviderError,
    LLMRequest,
    LLMResponse,
    MultiModelRouter,
    RecordedFixtureProvider,
)
from app.core.snapshot import build_snapshot
from app.core.triage import (
    STRATEGY_CONTEXT_SURGEON,
    STRATEGY_MODEL_FAILOVER,
    STRATEGY_SCHEMA_ADAPTER,
    RootCauseTriage,
)
from app.schemas.common import BreakerReason
from app.schemas.healing import BreakerEvent


class _StubProvider:
    def __init__(
        self,
        name: str,
        *,
        fail_with: LLMProviderError | None = None,
        reply: str = "ok",
    ) -> None:
        self._name = name
        self._fail_with = fail_with
        self._reply = reply
        self.calls: list[str] = []

    @property
    def provider_name(self) -> str:
        return self._name

    def is_configured(self) -> bool:
        return True

    async def complete(self, request: LLMRequest, *, model_id: str) -> LLMResponse:
        self.calls.append(model_id)
        if self._fail_with is not None:
            raise self._fail_with
        return LLMResponse(
            content=self._reply,
            model_id=model_id,
            provider=self._name,
            input_tokens=42,
            output_tokens=18,
            cost_usd=0.00002,
            latency_ms=11.5,
        )


@pytest.mark.asyncio
async def test_llm_router_uses_deterministic_fixture_when_keys_missing() -> None:
    fixtures = RecordedFixtureProvider()
    fixtures.register_fixture(
        "refund_planner",
        lambda _req, model: {"action": "refund", "model": model, "amount_cents": 4999},
    )
    router = MultiModelRouter(
        primary_model="gemini-2.5-flash",
        fallback_model="gpt-4o-mini",
        deterministic_fallback_enabled=True,
        providers={},
        fixture_provider=fixtures,
    )

    resp = await router.complete(
        LLMRequest(
            messages=[{"role": "user", "content": "Refund order ORD-100"}],
            response_format="json",
            metadata={"fixture_key": "refund_planner"},
        )
    )

    assert resp.used_deterministic_fixture is True
    assert resp.provider == "deterministic-fixture"
    assert resp.structured_payload == {
        "action": "refund",
        "model": "gemini-2.5-flash",
        "amount_cents": 4999,
    }
    assert resp.input_tokens > 0
    assert resp.output_tokens > 0
    assert resp.cost_usd >= 0.0


@pytest.mark.asyncio
async def test_llm_router_fails_over_on_retryable_429_error() -> None:
    primary = _StubProvider(
        "gemini",
        fail_with=LLMProviderError("rate limited", provider="gemini", status_code=429),
    )
    secondary = _StubProvider("openai", reply="recovered via failover")
    router = MultiModelRouter(
        primary_model="gemini-2.5-flash",
        fallback_model="gpt-4o-mini",
        deterministic_fallback_enabled=False,
        providers={"gemini": primary, "openai": secondary},
    )

    resp = await router.complete(LLMRequest(messages=[{"role": "user", "content": "triage alert"}]))

    assert primary.calls == ["gemini-2.5-flash"]
    assert secondary.calls == ["gpt-4o-mini"]
    assert resp.content == "recovered via failover"
    assert resp.provider == "openai"
    assert resp.used_fallback is True
    assert resp.used_deterministic_fixture is False


@pytest.mark.asyncio
async def test_llm_router_raises_when_deterministic_fallback_disabled() -> None:
    primary = _StubProvider(
        "gemini",
        fail_with=LLMProviderError("outage", provider="gemini", status_code=503),
    )
    router = MultiModelRouter(
        primary_model="gemini-2.5-flash",
        fallback_model="gpt-4o-mini",
        deterministic_fallback_enabled=False,
        providers={"gemini": primary},
    )

    with pytest.raises(LLMProviderError, match="outage"):
        await router.complete(LLMRequest(messages=[{"role": "user", "content": "ping"}]))


def test_triage_selects_rewind_depth_and_ranks_strategies() -> None:
    s0 = build_snapshot(
        run_id="run_t1",
        node_id="intake",
        agent_role="Intake",
        step_index=0,
        messages=[],
        memory_state={"order_id": "ORD-1"},
    )
    s1 = build_snapshot(
        run_id="run_t1",
        node_id="plan",
        agent_role="Planner",
        step_index=1,
        messages=[],
        memory_state={"order_id": "ORD-1", "amount": 49.99},
        parent_snapshot_id=s0.snapshot_id,
    )
    s2 = build_snapshot(
        run_id="run_t1",
        node_id="execute",
        agent_role="Executor",
        step_index=2,
        messages=[],
        memory_state={"order_id": "ORD-1", "amount": 49.99},
        parent_snapshot_id=s1.snapshot_id,
    )

    triage = RootCauseTriage()

    # Schema violation -> k=1 rewind to s1, SchemaAndPayloadAdapter ranked #1
    schema_event = BreakerEvent(
        breaker_id="brk_1",
        run_id="run_t1",
        snapshot_id=s2.snapshot_id,
        node_id="execute",
        reason=BreakerReason.SCHEMA_VIOLATION,
        invariant_name="schema_drift",
        diagnostic_summary="HTTP 422 missing amount_cents",
        observed_value={"status_code": 422, "missing_field": "amount_cents"},
        recommended_rewind_depth=1,
    )
    plan_schema = triage.analyze(schema_event, [s0, s1, s2])
    assert plan_schema.rewind_depth == 1
    assert plan_schema.rewind_snapshot_id == s1.snapshot_id
    assert plan_schema.resume_node_id == "execute"
    assert plan_schema.replay_source_node is False
    assert plan_schema.ranked_strategies[0].strategy_name == STRATEGY_SCHEMA_ADAPTER

    # HTTP 429 storm -> ModelAndProviderFailover ranked #1
    rate_event = BreakerEvent(
        breaker_id="brk_2",
        run_id="run_t1",
        snapshot_id=s2.snapshot_id,
        node_id="execute",
        reason=BreakerReason.TOOL_HTTP_ERROR,
        invariant_name="http_429_storm",
        diagnostic_summary="HTTP 429 Too Many Requests",
        observed_value={"status_code": 429, "error_type": "http_429_storm"},
        recommended_rewind_depth=1,
    )
    plan_rate = triage.analyze(rate_event, [s0, s1, s2])
    assert plan_rate.ranked_strategies[0].strategy_name == STRATEGY_MODEL_FAILOVER

    # Semantic loop -> k=2 rewind to s0, ContextSurgeon ranked #1
    loop_event = BreakerEvent(
        breaker_id="brk_3",
        run_id="run_t1",
        snapshot_id=s2.snapshot_id,
        node_id="execute",
        reason=BreakerReason.SEMANTIC_LOOP,
        invariant_name="semantic_retry_loop",
        diagnostic_summary="Repeated identical tool call",
        recommended_rewind_depth=2,
    )
    plan_loop = triage.analyze(loop_event, [s0, s1, s2])
    assert plan_loop.rewind_depth == 2
    assert plan_loop.rewind_snapshot_id == s0.snapshot_id
    assert plan_loop.resume_node_id == "plan"
    assert plan_loop.ranked_strategies[0].strategy_name == STRATEGY_CONTEXT_SURGEON

    # Root-node failure clamps k=0 and sets replay_source_node=True
    root_event = BreakerEvent(
        breaker_id="brk_4",
        run_id="run_t1",
        snapshot_id=s0.snapshot_id,
        node_id="intake",
        reason=BreakerReason.CONTEXT_OVERFLOW,
        invariant_name="context_budget",
        diagnostic_summary="40K token overflow",
        recommended_rewind_depth=2,
    )
    plan_root = triage.analyze(root_event, [s0])
    assert plan_root.rewind_depth == 0
    assert plan_root.rewind_snapshot_id == s0.snapshot_id
    assert plan_root.replay_source_node is True


@pytest.mark.asyncio
async def test_coordinator_wires_live_llm_and_records_execution_provenance(
    tmp_path: pytest.TempPathFactory,
) -> None:
    from app.core.healer import SelfHealingCoordinator
    from app.db.session import DatabaseManager
    from app.scenarios import get_scenario
    from app.schemas.healing import ChaosFaultConfig

    db_url = f"sqlite+aiosqlite:///{tmp_path}/live_llm_test.db"
    db = DatabaseManager(db_url)
    await db.init_db()

    live_provider = _StubProvider(
        "gemini",
        reply="Live Gemini verified duplicate charge refund for ord_98421.",
    )
    live_router = MultiModelRouter(
        primary_model="gemini-2.5-flash",
        fallback_model="gpt-4o-mini",
        deterministic_fallback_enabled=True,
        providers={"gemini": live_provider},
    )
    assert live_router.active_mode_summary() == ("live_llm", "gemini", "gemini-2.5-flash")

    replay_router = MultiModelRouter(
        primary_model="gemini-2.5-flash",
        fallback_model="gpt-4o-mini",
        deterministic_fallback_enabled=True,
        providers={},
    )
    assert replay_router.active_mode_summary() == (
        "deterministic_replay",
        "deterministic-fixture",
        "gemini-2.5-flash",
    )

    scenario = get_scenario("finops_refund")
    coordinator = SelfHealingCoordinator(db, llm_router=live_router)
    result = await coordinator.execute_run(
        scenario.build_workflow(None),
        initial_memory=dict(scenario.default_initial_memory),
        initial_messages=[dict(m) for m in scenario.default_initial_messages],
        chaos_config=ChaosFaultConfig(enabled_faults=[]),
        breaker=scenario.build_breaker(),
        oracle=scenario.build_oracle(None),
        load_active_policies=False,
    )

    assert len(live_provider.calls) == 2
    intake_snap = result.main_result.snapshots[0]
    assert intake_snap.telemetry.execution_mode == "live_llm"
    assert intake_snap.telemetry.llm_provider == "gemini"
    assert intake_snap.memory_state["intake_summary"] == (
        "Live Gemini verified duplicate charge refund for ord_98421."
    )
    assert result.main_result.total_telemetry.execution_mode == "live_llm"

    await db.dispose()
