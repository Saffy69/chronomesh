"""Day 3 E2E tests: fault -> 3 parallel forks -> oracle winner -> policy -> 0-retry re-run."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

from app.core.breaker import CircuitBreaker
from app.core.chaos import ChaosFaultProxy
from app.core.dag_runner import NodeContext, NodeOutput
from app.core.events import EventBus
from app.core.healer import SelfHealingCoordinator
from app.core.oracle import DeterministicOracle
from app.core.triage import STRATEGY_SCHEMA_ADAPTER
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import (
    BranchOutcome,
    ChaosFaultType,
    PolicyType,
    RunStatus,
    StreamEventType,
)
from app.schemas.healing import ChaosFaultConfig
from app.sdk.decorators import ChronoMeshWorkflow


def _build_refund_workflow(chaos: ChaosFaultProxy) -> ChronoMeshWorkflow:
    wf = ChronoMeshWorkflow(
        scenario_id="finops_refund_e2e",
        name="FinOps Refund Swarm (E2E)",
        default_model_id="gemini-2.5-flash",
    )

    @wf.node(node_id="parse_claim", role="intake_analyst")
    async def parse_claim(ctx: NodeContext) -> NodeOutput:
        ctx.memory_state["order_id"] = "ord_90210"
        ctx.memory_state["amount"] = 49.99
        ctx.record_usage(input_tokens=120, output_tokens=45)
        return NodeOutput(memory_updates={"claim_validated": True})

    @wf.node(node_id="issue_refund", role="payment_executor")
    async def issue_refund(ctx: NodeContext) -> NodeOutput:
        raw_args = {
            "order_id": ctx.memory_state["order_id"],
            "amount": ctx.memory_state["amount"],
        }
        normalized_args = dict(raw_args)
        applied_ids: list[str] = []

        for policy in ctx.active_policies:
            if (
                policy.enabled
                and policy.target_node_id == "issue_refund"
                and policy.policy_type == PolicyType.PRE_TOOL_ADAPTER
            ):
                normalized_args["amount_cents"] = round(float(normalized_args.pop("amount")) * 100)
                applied_ids.append(policy.policy_id)

        ctx.record_tool_call(
            "stripe_refund",
            raw_args,
            normalized_args=normalized_args,
            applied_policy_ids=applied_ids,
        )
        ctx.record_usage(input_tokens=180, output_tokens=60)

        outcome = chaos.intercept_tool_call(
            node_id="issue_refund",
            tool_name="stripe_refund",
            args=normalized_args,
            model_id=ctx.model_id,
            active_policies=ctx.active_policies,
        )
        if outcome.injected and outcome.tool_result is not None:
            ctx.record_tool_result(
                ok=outcome.tool_result.ok,
                status_code=outcome.tool_result.status_code,
                payload=outcome.tool_result.payload,
                error_type=outcome.tool_result.error_type,
                error_message=outcome.tool_result.error_message,
                latency_ms=outcome.tool_result.latency_ms,
            )
            return NodeOutput()

        ctx.record_tool_result(
            ok=True,
            status_code=200,
            payload={"refund_id": "re_7712", "amount_cents": normalized_args.get("amount_cents")},
            latency_ms=12.0,
        )
        return NodeOutput(memory_updates={"refund_status": "succeeded"})

    return wf


@pytest.mark.asyncio
async def test_day3_e2e_fault_to_parallel_forks_oracle_policy_and_zero_retry_rerun(
    tmp_path: Path,
) -> None:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'day3_e2e.db'}")
    await db.init_db()
    bus = EventBus()

    try:
        chaos_config = ChaosFaultConfig(
            enabled_faults=[ChaosFaultType.SCHEMA_DRIFT],
            target_node_id="issue_refund",
        )
        chaos = ChaosFaultProxy(chaos_config)
        wf = _build_refund_workflow(chaos)
        breaker = CircuitBreaker()
        oracle = DeterministicOracle(event_bus=bus)
        coordinator = SelfHealingCoordinator(db, event_bus=bus)

        # Run #1: chaos fault trips breaker -> 3 parallel forks -> oracle promotes Strategy A.
        run1 = await coordinator.execute_run(
            wf,
            chaos_config=chaos_config,
            breaker=breaker,
            oracle=oracle,
            run_id="run_day3_001",
        )

        assert run1.status == RunStatus.COMPLETED
        assert run1.healed is True
        assert run1.escalated is False
        assert run1.rewind_plan is not None
        assert run1.rewind_plan.rewind_depth == 1
        assert run1.fork_batch is not None
        assert len(run1.fork_batch.branches) == 3

        assert run1.verdict is not None
        assert run1.verdict.winner is not None
        assert run1.verdict.winner.branch.strategy_name == STRATEGY_SCHEMA_ADAPTER
        assert run1.verdict.winner_scorecard is not None
        assert run1.verdict.winner_scorecard.outcome == BranchOutcome.PROMOTED
        assert run1.verdict.winner_scorecard.pareto_score > 70.0

        assert run1.synthesized_policy is not None
        assert run1.synthesized_policy.policy.policy_type == PolicyType.PRE_TOOL_ADAPTER
        assert run1.synthesized_policy.policy.version == 1
        assert run1.regression_pytest_code is not None
        ast.parse(run1.regression_pytest_code)

        # Verify SSE event sequence covers the complete self-healing lifecycle.
        event_types = [ev.event_type for ev in bus.get_history("run_day3_001")]
        assert StreamEventType.RUN_STARTED in event_types
        assert StreamEventType.BREAKER_TRIPPED in event_types
        assert StreamEventType.REWIND_SELECTED in event_types
        assert event_types.count(StreamEventType.FORK_SPAWNED) == 3
        assert StreamEventType.ORACLE_SCORED in event_types
        assert StreamEventType.POLICY_PATCHED in event_types
        assert event_types[-1] == StreamEventType.RUN_COMPLETED

        # Verify persisted scorecards and policy in SQLite-WAL.
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            cards = await repo.list_run_scorecards("run_day3_001")
            assert len(cards) == 3
            policies = await repo.list_policies(scenario_id="finops_refund_e2e", enabled_only=True)
            assert len(policies) == 1
            assert policies[0].policy_id == run1.synthesized_policy.policy.policy_id

        # Run #2: same chaos fault active -> hot-patched policy prevents trip (0 retries).
        chaos_run2 = ChaosFaultProxy(chaos_config)
        wf_run2 = _build_refund_workflow(chaos_run2)
        run2 = await coordinator.execute_run(
            wf_run2,
            chaos_config=chaos_config,
            breaker=breaker,
            oracle=oracle,
            run_id="run_day3_002",
        )

        assert run2.status == RunStatus.COMPLETED
        assert run2.healed is False
        assert run2.escalated is False
        assert run2.fork_batch is None
        assert run2.main_result.breaker_events == []
        assert run2.main_result.total_telemetry.retries == 0
        assert run2.main_result.final_snapshot is not None
        assert run2.main_result.final_snapshot.memory_state["refund_status"] == "succeeded"

        # Run #2 has strictly fewer total snapshots & lower cumulative cost than Run #1.
        run1_total_cost = run1.main_result.total_telemetry.cost_usd + (
            run1.verdict.winner.run_result.total_telemetry.cost_usd
            if run1.verdict.winner.run_result is not None
            else 0.0
        )
        assert run2.main_result.total_telemetry.cost_usd < run1_total_cost
    finally:
        await db.dispose()


@pytest.mark.asyncio
async def test_coordinator_escalates_cleanly_when_all_forks_fail(tmp_path: Path) -> None:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'day3_escalate.db'}")
    await db.init_db()
    bus = EventBus()

    try:
        wf = ChronoMeshWorkflow(
            scenario_id="unrecoverable_demo",
            name="Unrecoverable Workflow",
            default_model_id="gemini-2.5-flash",
        )

        @wf.node(node_id="always_fails", role="worker")
        async def always_fails(ctx: NodeContext) -> NodeOutput:
            ctx.record_tool_call("broken_api", {"x": 1})
            ctx.record_tool_result(
                ok=False,
                status_code=503,
                error_type="service_unavailable",
                error_message="Downstream permanently unavailable",
            )
            return NodeOutput()

        coordinator = SelfHealingCoordinator(db, event_bus=bus)
        res = await coordinator.execute_run(
            wf,
            breaker=CircuitBreaker(),
            oracle=DeterministicOracle(event_bus=bus),
            run_id="run_escalate_001",
        )

        assert res.status == RunStatus.ESCALATED
        assert res.escalated is True
        assert res.healed is False
        assert res.synthesized_policy is None
        assert any(
            ev.event_type == StreamEventType.RUN_ESCALATED
            for ev in bus.get_history("run_escalate_001")
        )
    finally:
        await db.dispose()
