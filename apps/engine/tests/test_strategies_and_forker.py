"""Tests for Recovery Strategies A/B/C and Parallel CounterfactualForkRunner."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.breaker import CircuitBreaker
from app.core.chaos import ChaosFaultProxy, generate_poisoned_context
from app.core.dag_runner import DAGRunner, NodeContext
from app.core.events import EventBus, make_runner_event_hooks
from app.core.forker import CounterfactualForkRunner
from app.core.snapshot import build_snapshot, verify_snapshot_integrity
from app.core.strategies import (
    ContextSurgeon,
    ModelAndProviderFailover,
    SchemaAndPayloadAdapter,
    StrategyPatch,
    default_recovery_strategies,
)
from app.core.triage import (
    STRATEGY_CONTEXT_SURGEON,
    STRATEGY_MODEL_FAILOVER,
    STRATEGY_SCHEMA_ADAPTER,
    RewindPlan,
    RootCauseTriage,
)
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import (
    BreakerReason,
    ChaosFaultType,
    EdgeKind,
    PolicyType,
    RunStatus,
    StreamEventType,
)
from app.schemas.healing import BreakerEvent, ChaosFaultConfig
from app.schemas.snapshot import StateSnapshot
from app.sdk import ChronoMeshWorkflow


def test_strategies_build_typed_patches_and_policies() -> None:
    poison = generate_poisoned_context(target_tokens=8_000)
    s0 = build_snapshot(
        run_id="run_strat",
        node_id="prepare",
        agent_role="Planner",
        step_index=0,
        model_id="gemini-2.5-flash",
        messages=[{"role": "tool", "content": poison}],
        memory_state={"order_id": "ORD-42", "amount": 49.99, "raw_log": poison},
    )
    s1 = build_snapshot(
        run_id="run_strat",
        node_id="charge_refund",
        agent_role="Executor",
        step_index=1,
        model_id="gemini-2.5-flash",
        messages=[{"role": "tool", "content": poison}],
        memory_state={"order_id": "ORD-42", "amount": 49.99},
        parent_snapshot_id=s0.snapshot_id,
    )

    event = BreakerEvent(
        breaker_id="brk_strat",
        run_id="run_strat",
        snapshot_id=s1.snapshot_id,
        node_id="charge_refund",
        reason=BreakerReason.SCHEMA_VIOLATION,
        invariant_name="schema_drift",
        diagnostic_summary="HTTP 422 missing amount_cents",
        observed_value={
            "status_code": 422,
            "payload": {
                "deprecated_field": "amount",
                "missing_field": "amount_cents",
                "expected_type": "integer",
            },
        },
    )
    plan = RootCauseTriage().analyze(event, [s0, s1])

    # Strategy A: SchemaAndPayloadAdapter
    patch_a = SchemaAndPayloadAdapter().build_patch(
        rewind_plan=plan, source_snapshot=s0, scenario_id="finops_refund"
    )
    assert patch_a.memory_patch["amount_cents"] == 4999
    assert patch_a.candidate_policy is not None
    assert patch_a.candidate_policy.policy_type == PolicyType.PRE_TOOL_ADAPTER

    # Strategy B: ModelAndProviderFailover
    patch_b = ModelAndProviderFailover().build_patch(
        rewind_plan=plan, source_snapshot=s0, scenario_id="finops_refund"
    )
    assert patch_b.override_model_id == "gpt-4o-mini"
    assert patch_b.candidate_policy is not None
    assert patch_b.candidate_policy.policy_type == PolicyType.PROVIDER_FAILOVER

    # Strategy C: ContextSurgeon
    patch_c = ContextSurgeon().build_patch(
        rewind_plan=plan, source_snapshot=s0, scenario_id="finops_refund"
    )
    assert patch_c.compacted_messages is not None
    assert len(patch_c.compacted_messages[0]["content"]) < 850
    assert len(patch_c.memory_patch["raw_log"]) < 1250
    assert patch_c.candidate_policy is not None
    assert patch_c.candidate_policy.policy_type == PolicyType.CONTEXT_COMPACTION


@pytest.mark.asyncio
async def test_parallel_counterfactual_fork_runner_isolates_cow_state(tmp_path: Path) -> None:
    db_path = tmp_path / "forker_cow.db"
    db = DatabaseManager(f"sqlite+aiosqlite:///{db_path}")
    await db.init_db()

    try:
        chaos_cfg = ChaosFaultConfig(
            enabled_faults=[ChaosFaultType.SCHEMA_DRIFT],
            target_node_id="execute_refund",
        )
        chaos = ChaosFaultProxy(chaos_cfg)
        wf = ChronoMeshWorkflow(
            name="FinOps Refund Test",
            scenario_id="finops_refund",
            default_model_id="gemini-2.5-flash",
        )

        @wf.node(node_id="validate_order", role="Validator")
        async def validate_order(ctx: NodeContext) -> dict[str, object]:
            ctx.add_message("assistant", "Order validated for refund")
            return {"order_id": "ORD-777", "amount": 49.99, "validated": True}

        @wf.node(node_id="execute_refund", role="PaymentExecutor")
        async def execute_refund(ctx: NodeContext) -> dict[str, object]:
            has_adapter = any(
                p.enabled and p.policy_type == PolicyType.PRE_TOOL_ADAPTER
                for p in ctx.active_policies
            )
            if has_adapter and "amount_cents" in ctx.memory_state:
                args: dict[str, object] = {
                    "order_id": ctx.memory_state["order_id"],
                    "amount_cents": ctx.memory_state["amount_cents"],
                }
            else:
                args = {
                    "order_id": ctx.memory_state["order_id"],
                    "amount": ctx.memory_state["amount"],
                }

            ctx.record_tool_call("stripe.refund", args)
            outcome = chaos.intercept_tool_call(
                node_id=ctx.node_id,
                tool_name="stripe.refund",
                args=args,
                model_id=ctx.model_id,
                active_policies=ctx.active_policies,
            )
            if outcome.injected and outcome.tool_result is not None:
                ctx.tool_result = outcome.tool_result
                return {"refund_status": "rejected"}

            ctx.record_tool_result(
                ok=True,
                status_code=200,
                payload={"refund_id": "re_999", "amount_cents": args.get("amount_cents")},
            )
            return {"refund_status": "succeeded", "refund_id": "re_999"}

        @wf.node(node_id="notify_customer", role="Notifier")
        async def notify_customer(ctx: NodeContext) -> dict[str, object]:
            return {"notified": True, "refund_id": ctx.memory_state.get("refund_id")}

        bus = EventBus()
        hooks = make_runner_event_hooks(bus)
        breaker = CircuitBreaker()

        # Main run trips on SCHEMA_DRIFT at execute_refund
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            runner = DAGRunner(
                repo,
                breaker=breaker,
                on_node_started=hooks[0],
                on_checkpoint=hooks[1],
                on_breaker_tripped=hooks[2],
            )
            main_result = await runner.run_workflow(
                wf,
                run_id="run_fork_e2e",
                chaos_config=chaos_cfg,
            )
            assert main_result.status == RunStatus.HEALING
            assert len(main_result.breaker_events) == 1
            tripped_event = main_result.breaker_events[0]
            ancestor_chain = await repo.get_ancestor_chain(tripped_event.snapshot_id)

        source_snap = ancestor_chain[0]
        source_hash_before = source_snap.content_hash
        source_memory_before = dict(source_snap.memory_state)

        rewind_plan = RootCauseTriage().analyze(tripped_event, ancestor_chain)
        assert rewind_plan.rewind_snapshot_id == source_snap.snapshot_id

        forker = CounterfactualForkRunner(db, event_bus=bus)
        batch = await forker.run_forks(wf, rewind_plan, breaker=breaker, max_branches=3)

        assert batch.rewind_edge is not None
        assert batch.rewind_edge.edge_kind == EdgeKind.REWIND
        assert len(batch.branches) == 3

        by_strategy = {b.branch.strategy_name: b for b in batch.branches}
        assert set(by_strategy.keys()) == {
            STRATEGY_SCHEMA_ADAPTER,
            STRATEGY_MODEL_FAILOVER,
            STRATEGY_CONTEXT_SURGEON,
        }

        # Strategy A heals and completes the remaining DAG cleanly
        winner = by_strategy[STRATEGY_SCHEMA_ADAPTER]
        assert winner.succeeded is True
        assert winner.run_result is not None
        assert winner.run_result.final_snapshot is not None
        assert winner.run_result.final_snapshot.node_id == "notify_customer"
        assert winner.run_result.final_snapshot.memory_state["refund_id"] == "re_999"

        # Sibling strategies trip on SCHEMA_DRIFT without crashing the batch
        assert by_strategy[STRATEGY_MODEL_FAILOVER].succeeded is False
        assert by_strategy[STRATEGY_CONTEXT_SURGEON].succeeded is False

        # Verify strict COW immutability of the rewound ancestor snapshot in DB
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            reloaded = await repo.get_snapshot(source_snap.snapshot_id)
            assert reloaded is not None
            assert reloaded.content_hash == source_hash_before
            assert reloaded.memory_state == source_memory_before
            assert verify_snapshot_integrity(reloaded) is True

            edges = await repo.list_run_edges("run_fork_e2e")
            edge_kinds = [e.edge_kind for e in edges]
            assert edge_kinds.count(EdgeKind.REWIND) == 1
            assert edge_kinds.count(EdgeKind.COUNTERFACTUAL_FORK) == 3

        # Verify SSE event bus recorded REWIND_SELECTED and 3 FORK_SPAWNED events
        history = bus.get_history("run_fork_e2e")
        event_types = [ev.event_type for ev in history]
        assert event_types.count(StreamEventType.REWIND_SELECTED) == 1
        assert event_types.count(StreamEventType.FORK_SPAWNED) == 3
    finally:
        await db.dispose()


class _ExplodingStrategy:
    @property
    def name(self) -> str:
        return STRATEGY_CONTEXT_SURGEON

    def build_patch(
        self,
        *,
        rewind_plan: RewindPlan,
        source_snapshot: StateSnapshot,
        scenario_id: str,
    ) -> StrategyPatch:
        raise RuntimeError("simulated strategy crash")


@pytest.mark.asyncio
async def test_crashing_branch_does_not_cancel_sibling_forks(tmp_path: Path) -> None:
    db_path = tmp_path / "forker_crash.db"
    db = DatabaseManager(f"sqlite+aiosqlite:///{db_path}")
    await db.init_db()

    try:
        wf = ChronoMeshWorkflow(name="Isolation Test", scenario_id="iso_test")

        @wf.node(node_id="step_1", role="Start")
        async def step_1(_ctx: NodeContext) -> dict[str, object]:
            return {"amount": 10.0}

        @wf.node(node_id="step_2", role="Work")
        async def step_2(ctx: NodeContext) -> dict[str, object]:
            return {"done": True, "amount_cents": ctx.memory_state.get("amount_cents")}

        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            runner = DAGRunner(repo)
            res = await runner.run_workflow(wf, run_id="run_iso")
            s0, s1 = res.snapshots

        event = BreakerEvent(
            breaker_id="brk_iso",
            run_id="run_iso",
            snapshot_id=s1.snapshot_id,
            node_id="step_2",
            reason=BreakerReason.SCHEMA_VIOLATION,
            invariant_name="schema_check",
            diagnostic_summary="missing amount_cents",
        )
        plan = RootCauseTriage().analyze(event, [s0, s1])

        strategies = default_recovery_strategies()
        strategies[STRATEGY_CONTEXT_SURGEON] = _ExplodingStrategy()

        forker = CounterfactualForkRunner(db, strategies=strategies)
        batch = await forker.run_forks(wf, plan, max_branches=3)

        by_name = {b.branch.strategy_name: b for b in batch.branches}
        crash_error = by_name[STRATEGY_CONTEXT_SURGEON].error
        assert crash_error is not None
        assert "simulated strategy crash" in crash_error
        assert by_name[STRATEGY_SCHEMA_ADAPTER].succeeded is True
        assert by_name[STRATEGY_MODEL_FAILOVER].succeeded is True
    finally:
        await db.dispose()
