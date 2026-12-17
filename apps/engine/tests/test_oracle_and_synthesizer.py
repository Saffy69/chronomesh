"""Unit tests for DeterministicOracle, PolicySynthesizer, and RegressionFixtureExporter."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

from app.core.breaker import BudgetCeiling, InvariantResult
from app.core.dag_runner import DAGRunResult
from app.core.events import EventBus
from app.core.forker import ForkBatchResult, ForkBranchResult
from app.core.oracle import DeterministicOracle, compute_pareto_score
from app.core.regression import RegressionFixtureExporter, render_pytest_fixture
from app.core.snapshot import build_snapshot
from app.core.strategies import StrategyPatch
from app.core.synthesizer import PolicyRegistry, PolicySynthesizer, diff_policies, policy_to_yaml
from app.core.triage import STRATEGY_MODEL_FAILOVER, STRATEGY_SCHEMA_ADAPTER, RewindPlan
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import (
    BranchKind,
    BranchOutcome,
    BreakerReason,
    NodeStatus,
    PolicyType,
    RunStatus,
    StreamEventType,
    TelemetryMetrics,
    ToolCallRecord,
    ToolResultRecord,
)
from app.schemas.healing import BreakerEvent, CounterfactualBranch, GuardrailPolicy
from app.schemas.snapshot import StateSnapshot


def _make_branch_result(
    *,
    run_id: str,
    branch_id: str,
    strategy_name: str,
    parent_snapshot_id: str,
    cost_usd: float,
    latency_ms: float,
    ok: bool = True,
    status: RunStatus = RunStatus.COMPLETED,
    candidate_policy: GuardrailPolicy | None = None,
) -> ForkBranchResult:
    snap = build_snapshot(
        run_id=run_id,
        branch_id=branch_id,
        branch_kind=BranchKind.COUNTERFACTUAL,
        parent_snapshot_id=parent_snapshot_id,
        step_index=2,
        node_id="issue_refund",
        agent_role="finops",
        status=NodeStatus.HEALTHY if ok else NodeStatus.BREAKER_TRIPPED,
        model_id="gemini-2.5-flash",
        memory_state={"amount_cents": 4999, "ok": ok},
        tool_call=ToolCallRecord(
            tool_name="stripe_refund",
            raw_args={"amount_cents": 4999},
            normalized_args={"amount_cents": 4999},
        ),
        tool_result=ToolResultRecord(
            ok=ok,
            status_code=200 if ok else 422,
            payload={"refunded": ok},
            latency_ms=latency_ms,
        ),
        telemetry=TelemetryMetrics(
            input_tokens=100,
            output_tokens=50,
            cost_usd=cost_usd,
            latency_ms=latency_ms,
        ),
    )
    run_result = DAGRunResult(
        run_id=run_id,
        branch_id=branch_id,
        branch_kind=BranchKind.COUNTERFACTUAL,
        status=status,
        snapshots=[snap],
        edges=[],
        total_telemetry=snap.telemetry,
    )
    return ForkBranchResult(
        branch=CounterfactualBranch(
            branch_id=branch_id,
            run_id=run_id,
            parent_snapshot_id=parent_snapshot_id,
            strategy_name=strategy_name,
            hypothesis=f"Test {strategy_name}",
            resulting_snapshot_id=snap.snapshot_id,
        ),
        patch=StrategyPatch(
            strategy_name=strategy_name,
            hypothesis=f"Test {strategy_name}",
            candidate_policy=candidate_policy,
        ),
        run_result=run_result,
    )


def test_pareto_score_rewards_correctness_and_lower_cost_latency() -> None:
    failed = compute_pareto_score(
        schema_valid=False,
        invariants_passed=True,
        dry_run_passed=True,
        budget_passed=True,
        cost_usd=0.0001,
        latency_ms=10.0,
    )
    assert failed == 0.0

    fast_cheap = compute_pareto_score(
        schema_valid=True,
        invariants_passed=True,
        dry_run_passed=True,
        budget_passed=True,
        cost_usd=0.0005,
        latency_ms=40.0,
    )
    slow_expensive = compute_pareto_score(
        schema_valid=True,
        invariants_passed=True,
        dry_run_passed=True,
        budget_passed=True,
        cost_usd=0.008,
        latency_ms=900.0,
    )
    assert fast_cheap > slow_expensive > 60.0


@pytest.mark.asyncio
async def test_oracle_promotes_pareto_winner_and_persists_scorecards(tmp_path: Path) -> None:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'oracle.db'}")
    await db.init_db()
    bus = EventBus()

    try:
        run_id = "run_oracle_001"
        async with db.session() as session:
            await ControlPlaneRepository(session).create_run(run_id, "finops_refund")

        breaker_event = BreakerEvent(
            breaker_id="brk_001",
            run_id=run_id,
            snapshot_id="snap_tripped",
            node_id="issue_refund",
            reason=BreakerReason.SCHEMA_VIOLATION,
            invariant_name="tool_execution:stripe_refund",
            diagnostic_summary="Missing amount_cents",
        )
        rewind_plan = RewindPlan(
            run_id=run_id,
            breaker_event=breaker_event,
            tripped_snapshot_id="snap_tripped",
            rewind_snapshot_id="snap_parent",
            rewind_depth=1,
            resume_node_id="issue_refund",
            replay_source_node=False,
            root_cause_summary="schema drift",
            ranked_strategies=(),
        )

        failed_branch = _make_branch_result(
            run_id=run_id,
            branch_id="fork_fail",
            strategy_name="ContextSurgeon",
            parent_snapshot_id="snap_parent",
            cost_usd=0.0002,
            latency_ms=20.0,
            ok=False,
            status=RunStatus.FAILED,
        )
        expensive_branch = _make_branch_result(
            run_id=run_id,
            branch_id="fork_slow",
            strategy_name=STRATEGY_MODEL_FAILOVER,
            parent_snapshot_id="snap_parent",
            cost_usd=0.006,
            latency_ms=450.0,
            ok=True,
        )
        optimal_branch = _make_branch_result(
            run_id=run_id,
            branch_id="fork_fast",
            strategy_name=STRATEGY_SCHEMA_ADAPTER,
            parent_snapshot_id="snap_parent",
            cost_usd=0.0004,
            latency_ms=35.0,
            ok=True,
        )

        batch = ForkBatchResult(
            rewind_plan=rewind_plan,
            rewind_edge=None,
            branches=[failed_branch, expensive_branch, optimal_branch],
        )

        def check_cents_positive(snap: StateSnapshot) -> InvariantResult:
            val = snap.memory_state.get("amount_cents", 0)
            ok_val = isinstance(val, int) and val > 0
            return InvariantResult(
                passed=ok_val,
                invariant_name="amount_cents_positive",
                detail="amount_cents must be a positive integer",
            )

        oracle = DeterministicOracle(
            budget=BudgetCeiling(max_cost_usd=0.01, max_latency_ms=1000.0),
            global_invariants=[check_cents_positive],
            event_bus=bus,
        )
        verdict = await oracle.evaluate_batch(batch, db=db)

        assert not verdict.escalated
        assert verdict.winner is not None
        assert verdict.winner.branch.branch_id == "fork_fast"
        assert verdict.winner_scorecard is not None
        assert verdict.winner_scorecard.outcome == BranchOutcome.PROMOTED
        assert verdict.promoted_edge is not None

        outcomes = {c.branch_id: c.outcome for c in verdict.scorecards}
        assert outcomes == {
            "fork_fail": BranchOutcome.FAILED,
            "fork_slow": BranchOutcome.REJECTED,
            "fork_fast": BranchOutcome.PROMOTED,
        }

        async with db.session() as session:
            persisted = await ControlPlaneRepository(session).list_run_scorecards(run_id)
            assert len(persisted) == 3
            assert persisted[0].branch_id == "fork_fast"

        events = bus.get_history(run_id)
        assert any(e.event_type == StreamEventType.ORACLE_SCORED for e in events)
    finally:
        await db.dispose()


@pytest.mark.asyncio
async def test_policy_synthesizer_versions_diffs_toggles_and_exports_pytest(
    tmp_path: Path,
) -> None:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'policy.db'}")
    await db.init_db()
    bus = EventBus()

    try:
        registry = PolicyRegistry(db, event_bus=bus)
        synthesizer = PolicySynthesizer(registry)
        exporter = RegressionFixtureExporter()

        def build_batch(run_id: str, coercion: str) -> tuple[RewindPlan, ForkBatchResult]:
            policy = GuardrailPolicy(
                policy_id=f"pol_adapter_{run_id[-3:]}",
                scenario_id="finops_refund",
                target_node_id="issue_refund",
                policy_type=PolicyType.PRE_TOOL_ADAPTER,
                name="Pre-Tool Schema Adapter (amount -> amount_cents)",
                description="Convert legacy amount to integer amount_cents.",
                rule_spec={"field_renames": {"amount": "amount_cents"}, "coercion": coercion},
            )
            event = BreakerEvent(
                breaker_id=f"brk_{run_id[-3:]}",
                run_id=run_id,
                snapshot_id="snap_2",
                node_id="issue_refund",
                reason=BreakerReason.SCHEMA_VIOLATION,
                invariant_name="tool_execution:stripe_refund",
                diagnostic_summary="Missing amount_cents",
            )
            plan = RewindPlan(
                run_id=run_id,
                breaker_event=event,
                tripped_snapshot_id="snap_2",
                rewind_snapshot_id="snap_1",
                rewind_depth=1,
                resume_node_id="issue_refund",
                replay_source_node=False,
                root_cause_summary="schema drift",
                ranked_strategies=(),
            )
            branch = _make_branch_result(
                run_id=run_id,
                branch_id="fork_1",
                strategy_name=STRATEGY_SCHEMA_ADAPTER,
                parent_snapshot_id="snap_1",
                cost_usd=0.0003,
                latency_ms=25.0,
                ok=True,
                candidate_policy=policy,
            )
            return plan, ForkBatchResult(rewind_plan=plan, rewind_edge=None, branches=[branch])

        oracle = DeterministicOracle()

        plan1, batch1 = build_batch("run_001", "multiply_100_round_int")
        verdict1 = await oracle.evaluate_batch(batch1)
        fixture1 = exporter.build_fixture(
            scenario_id="finops_refund",
            rewind_plan=plan1,
            verdict=verdict1,
        )
        res1 = await synthesizer.synthesize_from_verdict(
            scenario_id="finops_refund",
            rewind_plan=plan1,
            verdict=verdict1,
            regression_fixture=fixture1,
        )
        assert res1 is not None
        assert res1.policy.version == 1
        assert "amount_cents" in policy_to_yaml(res1.policy)
        assert res1.diff.previous_version is None
        assert "field_renames" in res1.diff.added_keys

        # Second synthesis on same (scenario_id, target_node_id, policy_type) bumps to v2.
        plan2, batch2 = build_batch("run_002", "decimal_cents_exact")
        verdict2 = await oracle.evaluate_batch(batch2)
        res2 = await synthesizer.synthesize_from_verdict(
            scenario_id="finops_refund",
            rewind_plan=plan2,
            verdict=verdict2,
            regression_fixture=fixture1,
        )
        assert res2 is not None
        assert res2.policy.policy_id == res1.policy.policy_id
        assert res2.policy.version == 2
        assert "coercion" in res2.diff.changed_keys
        assert "-  coercion: multiply_100_round_int" in res2.diff.unified_diff
        assert "+  coercion: decimal_cents_exact" in res2.diff.unified_diff

        # Standalone diff helper matches.
        explicit_diff = diff_policies(res1.policy, res2.policy)
        assert explicit_diff.new_version == 2

        # Toggle off & verify enabled_only filtering.
        disabled = await registry.toggle_policy(res2.policy.policy_id, False)
        assert disabled.enabled is False
        assert await registry.list_policies(scenario_id="finops_refund", enabled_only=True) == []

        # Exported pytest regression test must parse cleanly and pass when executed.
        pytest_src = render_pytest_fixture(res1.policy)
        ast.parse(pytest_src)
        namespace: dict[str, object] = {}
        exec(compile(pytest_src, "<regression_fixture>", "exec"), namespace)
        test_fn = namespace["test_guardrail_regression_finops_refund_issue_refund"]
        assert callable(test_fn)
        test_fn()
    finally:
        await db.dispose()
