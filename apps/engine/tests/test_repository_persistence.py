"""Async persistence tests verifying SQLite-WAL, append-only snapshots, and branching DAGs."""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest

from app.db import ControlPlaneRepository, DatabaseManager, ImmutableSnapshotError
from app.schemas import (
    BranchKind,
    BranchOutcome,
    BreakerEvent,
    BreakerReason,
    ChaosFaultConfig,
    ChaosFaultType,
    EdgeKind,
    ExecutionEdge,
    GuardrailPolicy,
    NodeStatus,
    OracleCheckResult,
    OracleScorecard,
    PolicyType,
    RunStatus,
    StateSnapshot,
)


def _digest(label: str) -> str:
    return hashlib.sha256(label.encode("utf-8")).hexdigest()


@pytest.mark.asyncio
async def test_append_only_snapshots_and_branching_ancestor_chain(tmp_path: Path) -> None:
    """Repository must persist branching DAGs durably and reject snapshot mutation."""
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'repo_test.db'}")
    await db.init_db()

    try:
        healthy, journal = await db.check_health()
        assert healthy is True
        assert journal == "wal"

        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            await repo.create_run(
                run_id="run_branch_1",
                scenario_id="finops_refund",
                chaos_config=ChaosFaultConfig(enabled_faults=[ChaosFaultType.SCHEMA_DRIFT]),
                status=RunStatus.RUNNING,
            )

            s0 = StateSnapshot(
                snapshot_id="s0",
                content_hash=_digest("s0"),
                run_id="run_branch_1",
                parent_snapshot_id=None,
                branch_id="main",
                branch_kind=BranchKind.MAIN,
                step_index=0,
                node_id="triage",
                agent_role="Triage",
                status=NodeStatus.HEALTHY,
                memory_state={"invoice_id": "INV-42"},
            )
            s1_failed = StateSnapshot(
                snapshot_id="s1_failed",
                content_hash=_digest("s1_failed"),
                run_id="run_branch_1",
                parent_snapshot_id="s0",
                branch_id="main",
                branch_kind=BranchKind.MAIN,
                step_index=1,
                node_id="stripe_refund",
                agent_role="Refund Executor",
                status=NodeStatus.BREAKER_TRIPPED,
                memory_state={"invoice_id": "INV-42", "amount": 49.99},
                error_message="Schema drift: amount_cents missing",
            )
            s1_fork_a = StateSnapshot(
                snapshot_id="s1_fork_a",
                content_hash=_digest("s1_fork_a"),
                run_id="run_branch_1",
                parent_snapshot_id="s0",
                branch_id="fork_a",
                branch_kind=BranchKind.COUNTERFACTUAL,
                step_index=1,
                node_id="stripe_refund",
                agent_role="Refund Executor",
                status=NodeStatus.PROMOTED,
                memory_state={"invoice_id": "INV-42", "amount_cents": 4999},
            )
            s2_audit = StateSnapshot(
                snapshot_id="s2_audit",
                content_hash=_digest("s2_audit"),
                run_id="run_branch_1",
                parent_snapshot_id="s1_fork_a",
                branch_id="main",
                branch_kind=BranchKind.MAIN,
                step_index=2,
                node_id="audit_log",
                agent_role="Auditor",
                status=NodeStatus.HEALTHY,
                memory_state={"invoice_id": "INV-42", "refund_status": "succeeded"},
            )

            for snap in (s0, s1_failed, s1_fork_a, s2_audit):
                await repo.save_snapshot(snap)

            # Enforcing immutability: overwriting an existing snapshot_id must fail
            with pytest.raises(ImmutableSnapshotError):
                await repo.save_snapshot(s0)

            await repo.save_edge(
                ExecutionEdge(
                    edge_id="e_s0_s1f",
                    run_id="run_branch_1",
                    source_snapshot_id="s0",
                    target_snapshot_id="s1_failed",
                    edge_kind=EdgeKind.SEQUENTIAL,
                )
            )
            await repo.save_edge(
                ExecutionEdge(
                    edge_id="e_rewind",
                    run_id="run_branch_1",
                    source_snapshot_id="s1_failed",
                    target_snapshot_id="s0",
                    edge_kind=EdgeKind.REWIND,
                    label="Rewind 1 step",
                )
            )
            await repo.save_edge(
                ExecutionEdge(
                    edge_id="e_fork_a",
                    run_id="run_branch_1",
                    source_snapshot_id="s0",
                    target_snapshot_id="s1_fork_a",
                    edge_kind=EdgeKind.COUNTERFACTUAL_FORK,
                    label="Branch A: Schema Adapter",
                )
            )
            await repo.save_edge(
                ExecutionEdge(
                    edge_id="e_merge",
                    run_id="run_branch_1",
                    source_snapshot_id="s1_fork_a",
                    target_snapshot_id="s2_audit",
                    edge_kind=EdgeKind.PROMOTED_MERGE,
                )
            )

            await repo.update_run_summary(
                "run_branch_1",
                status=RunStatus.COMPLETED,
                total_cost_usd=0.009,
                total_latency_ms=1320.0,
                total_retries=1,
                healed_count=1,
            )

        # Open a brand-new session to confirm real SQLite persistence
        async with db.session() as read_session:
            read_repo = ControlPlaneRepository(read_session)
            run = await read_repo.get_run("run_branch_1")
            assert run is not None
            assert run.status == RunStatus.COMPLETED.value
            assert run.healed_count == 1

            all_snaps = await read_repo.list_run_snapshots("run_branch_1")
            assert len(all_snaps) == 4

            ancestor_chain = await read_repo.get_ancestor_chain("s2_audit")
            assert [s.snapshot_id for s in ancestor_chain] == ["s0", "s1_fork_a", "s2_audit"]

            edges = await read_repo.list_run_edges("run_branch_1")
            assert len(edges) == 4
            assert any(edge.edge_kind is EdgeKind.PROMOTED_MERGE for edge in edges)
    finally:
        await db.dispose()


@pytest.mark.asyncio
async def test_breaker_oracle_and_policy_toggle_persistence(tmp_path: Path) -> None:
    """Repository should persist breaker events, Pareto-ordered scorecards, and policy toggles."""
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'healing_test.db'}")
    await db.init_db()

    try:
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            await repo.create_run(run_id="run_heal_1", scenario_id="sre_triage")

            await repo.save_breaker_event(
                BreakerEvent(
                    breaker_id="brk_429",
                    run_id="run_heal_1",
                    snapshot_id="snap_2",
                    node_id="correlate_metrics",
                    reason=BreakerReason.TOOL_HTTP_ERROR,
                    invariant_name="http_2xx_response",
                    diagnostic_summary="Upstream returned HTTP 429 Too Many Requests",
                )
            )

            await repo.save_oracle_scorecard(
                "run_heal_1",
                OracleScorecard(
                    branch_id="fork_a",
                    strategy_name="SchemaAndPayloadAdapter",
                    snapshot_id="snap_2a",
                    schema_valid=True,
                    invariants_passed=False,
                    dry_run_passed=False,
                    checks=[
                        OracleCheckResult(
                            check_name="http_status",
                            category="dry_run",
                            passed=False,
                            detail="Still hit HTTP 429",
                        )
                    ],
                    latency_ms=400.0,
                    cost_usd=0.002,
                    pareto_score=0.0,
                    outcome=BranchOutcome.REJECTED,
                ),
            )
            await repo.save_oracle_scorecard(
                "run_heal_1",
                OracleScorecard(
                    branch_id="fork_b",
                    strategy_name="ModelAndProviderFailover",
                    snapshot_id="snap_2b",
                    schema_valid=True,
                    invariants_passed=True,
                    dry_run_passed=True,
                    checks=[
                        OracleCheckResult(
                            check_name="http_status",
                            category="dry_run",
                            passed=True,
                            detail="Secondary endpoint returned 200 OK",
                        )
                    ],
                    latency_ms=190.0,
                    cost_usd=0.001,
                    pareto_score=0.91,
                    outcome=BranchOutcome.PROMOTED,
                ),
            )

            await repo.upsert_policy(
                GuardrailPolicy(
                    policy_id="pol_failover_429",
                    scenario_id="sre_triage",
                    target_node_id="correlate_metrics",
                    policy_type=PolicyType.PROVIDER_FAILOVER,
                    name="Auto-Failover on 429 Storm",
                    description="Routes correlate_metrics to fallback provider with jitter.",
                    rule_spec={"fallback_provider": "secondary_mirror", "backoff_ms": 150},
                    source_run_id="run_heal_1",
                    source_breaker_reason=BreakerReason.TOOL_HTTP_ERROR,
                )
            )

        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            breakers = await repo.list_run_breaker_events("run_heal_1")
            assert len(breakers) == 1
            assert breakers[0].reason is BreakerReason.TOOL_HTTP_ERROR

            cards = await repo.list_run_scorecards("run_heal_1")
            assert [c.branch_id for c in cards] == ["fork_b", "fork_a"]
            assert cards[0].outcome is BranchOutcome.PROMOTED

            enabled = await repo.list_policies(scenario_id="sre_triage", enabled_only=True)
            assert len(enabled) == 1

            toggled = await repo.set_policy_enabled("pol_failover_429", enabled=False)
            assert toggled.enabled is False

            enabled_after = await repo.list_policies(scenario_id="sre_triage", enabled_only=True)
            assert enabled_after == []
    finally:
        await db.dispose()
