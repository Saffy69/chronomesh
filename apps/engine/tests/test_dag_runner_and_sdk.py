"""Unit tests for @mesh.node SDK decorators and the async DAGRunner."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.dag_runner import DAGRunner, NodeContext, NodeOutput
from app.core.snapshot import verify_snapshot_integrity
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import BranchKind, EdgeKind, NodeStatus, RunStatus
from app.schemas.snapshot import ExecutionEdge, StateMutationRequest, StateSnapshot
from app.sdk import ChronoMeshWorkflow, estimate_cost_usd


def _build_sample_workflow() -> ChronoMeshWorkflow:
    mesh = ChronoMeshWorkflow(
        name="Refund Verification Workflow",
        scenario_id="finops_refund_demo",
        default_model_id="gemini-2.5-flash",
    )

    @mesh.node("intake", role="intake-agent", label="Parse Ticket")
    def parse_ticket(ctx: NodeContext) -> dict[str, object]:
        ctx.add_message("user", f"Refund order {ctx.memory_state['order_id']}")
        ctx.record_usage(input_tokens=400, output_tokens=100)
        return {"parsed": True, "amount_cents": int(ctx.memory_state["amount_usd"] * 100)}

    @mesh.node("execute_refund", role="refund-executor", label="Execute Refund")
    async def execute_refund(ctx: NodeContext) -> NodeOutput:
        amount_cents = ctx.memory_state["amount_cents"]
        if ctx.memory_state.get("force_crash"):
            raise RuntimeError("Simulated gateway schema crash")

        tool_call = ctx.record_tool_call(
            "stripe_refund",
            raw_args={"order_id": ctx.memory_state["order_id"], "amount_cents": amount_cents},
        )
        tool_result = ctx.record_tool_result(
            ok=True,
            status_code=200,
            payload={"refund_id": f"re_{ctx.memory_state['order_id']}", "cents": amount_cents},
            latency_ms=18.5,
        )
        ctx.record_usage(input_tokens=600, output_tokens=200)
        return NodeOutput(
            memory_updates={"refund_id": tool_result.payload["refund_id"], "settled": True},
            messages_append=[{"role": "assistant", "content": "Refund settled"}],
            tool_call=tool_call,
            tool_result=tool_result,
        )

    @mesh.node("notify", role="notifier", label="Notify Customer")
    async def notify_customer(ctx: NodeContext) -> dict[str, object]:
        ctx.record_usage(input_tokens=200, output_tokens=80)
        return {"notified": True, "used_model": ctx.model_id}

    return mesh


def test_sdk_duplicate_node_id_raises() -> None:
    mesh = ChronoMeshWorkflow(name="DupTest", scenario_id="dup")

    @mesh.node("step_a", role="planner")
    async def first(ctx: NodeContext) -> None:
        return None

    with pytest.raises(ValueError, match="Duplicate node_id 'step_a'"):

        @mesh.node("step_a", role="planner")
        async def second(ctx: NodeContext) -> None:
            return None


@pytest.mark.asyncio
async def test_dag_runner_executes_sdk_workflow_and_records_telemetry(tmp_path: Path) -> None:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'runner.db'}")
    await db.init_db()
    workflow = _build_sample_workflow()
    hook_events: list[tuple[str, str | None]] = []

    async def on_checkpoint(snap: StateSnapshot, edge: ExecutionEdge | None) -> None:
        hook_events.append((snap.node_id, edge.edge_kind.value if edge else None))

    try:
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            runner = DAGRunner(repo, on_checkpoint=on_checkpoint)

            result = await runner.run_workflow(
                workflow,
                run_id="run_happy",
                initial_memory={"order_id": "ord_101", "amount_usd": 25.50},
            )

            assert result.status == RunStatus.COMPLETED
            assert len(result.snapshots) == 3
            assert len(result.edges) == 2
            assert hook_events == [
                ("intake", None),
                ("execute_refund", "sequential"),
                ("notify", "sequential"),
            ]

            for snap in result.snapshots:
                assert verify_snapshot_integrity(snap) is True
                assert snap.telemetry.latency_ms >= 0.0

            expected_cost = round(
                estimate_cost_usd("gemini-2.5-flash", 400, 100)
                + estimate_cost_usd("gemini-2.5-flash", 600, 200)
                + estimate_cost_usd("gemini-2.5-flash", 200, 80),
                6,
            )
            assert result.total_telemetry.input_tokens == 1200
            assert result.total_telemetry.output_tokens == 380
            assert result.total_telemetry.cost_usd == pytest.approx(expected_cost, abs=1e-6)

            assert result.final_snapshot is not None
            assert result.final_snapshot.memory_state["settled"] is True
            assert result.final_snapshot.memory_state["notified"] is True

            persisted_run = await repo.get_run("run_happy")
            assert persisted_run is not None
            assert persisted_run.status == RunStatus.COMPLETED.value
            assert persisted_run.total_cost_usd == pytest.approx(expected_cost, abs=1e-6)
    finally:
        await db.dispose()


@pytest.mark.asyncio
async def test_fork_from_ancestor_snapshot_preserves_original_and_recovers_crash(
    tmp_path: Path,
) -> None:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'fork.db'}")
    await db.init_db()
    workflow = _build_sample_workflow()

    try:
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            runner = DAGRunner(repo)

            # Main run crashes at step 1 (execute_refund).
            main_result = await runner.run_workflow(
                workflow,
                run_id="run_recover",
                initial_memory={"order_id": "ord_999", "amount_usd": 40.0, "force_crash": True},
            )
            assert main_result.status == RunStatus.FAILED
            assert len(main_result.snapshots) == 2
            intake_snap = main_result.snapshots[0]
            failed_snap = main_result.snapshots[1]
            assert intake_snap.status == NodeStatus.HEALTHY
            assert failed_snap.status == NodeStatus.FAILED
            assert failed_snap.error_message is not None
            assert "RuntimeError" in failed_snap.error_message

            original_intake_hash = intake_snap.content_hash

            # Fork from the healthy ancestor `intake_snap`, patching out `force_crash`
            # and switching models to gemini-2.5-pro.
            mutation = StateMutationRequest(
                source_snapshot_id=intake_snap.snapshot_id,
                memory_patch={"force_crash": False, "amount_cents": 4500},
                override_model_id="gemini-2.5-pro",
                override_system_instruction="Use strict schema adapter",
                branch_label="manual-fix",
            )
            fork_result = await runner.fork_from_snapshot(
                workflow,
                source_snapshot_id=intake_snap.snapshot_id,
                mutation=mutation,
                branch_kind=BranchKind.MANUAL_FORK,
                edge_kind=EdgeKind.MANUAL_FORK,
            )

            assert fork_result.status == RunStatus.COMPLETED
            assert fork_result.branch_kind == BranchKind.MANUAL_FORK
            assert [s.node_id for s in fork_result.snapshots] == ["execute_refund", "notify"]
            assert fork_result.edges[0].source_snapshot_id == intake_snap.snapshot_id
            assert fork_result.edges[0].edge_kind == EdgeKind.MANUAL_FORK
            assert fork_result.edges[1].edge_kind == EdgeKind.SEQUENTIAL

            final_fork = fork_result.final_snapshot
            assert final_fork is not None
            assert final_fork.memory_state["amount_cents"] == 4500
            assert final_fork.memory_state["used_model"] == "gemini-2.5-pro"
            assert final_fork.messages[0] == {
                "role": "system",
                "content": "Use strict schema adapter",
            }

            # Verify ancestor chain from the forked leaf walks back cleanly to intake.
            chain = await repo.get_ancestor_chain(final_fork.snapshot_id)
            assert [s.node_id for s in chain] == ["intake", "execute_refund", "notify"]
            assert chain[0].snapshot_id == intake_snap.snapshot_id

            # Verify the original ancestor snapshot in DB was never mutated.
            reloaded_intake = await repo.get_snapshot(intake_snap.snapshot_id)
            assert reloaded_intake is not None
            assert reloaded_intake.content_hash == original_intake_hash
            assert reloaded_intake.memory_state["force_crash"] is True
            assert reloaded_intake.memory_state["amount_cents"] == 4000
    finally:
        await db.dispose()


@pytest.mark.asyncio
async def test_fork_with_replay_source_node_reexecutes_target_step(tmp_path: Path) -> None:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / 'replay.db'}")
    await db.init_db()
    workflow = _build_sample_workflow()

    try:
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            runner = DAGRunner(repo)

            main_result = await runner.run_workflow(
                workflow,
                run_id="run_replay",
                initial_memory={"order_id": "ord_7", "amount_usd": 10.0},
            )
            refund_snap = main_result.snapshots[1]

            fork_result = await runner.fork_from_snapshot(
                workflow,
                source_snapshot_id=refund_snap.snapshot_id,
                mutation=StateMutationRequest(
                    source_snapshot_id=refund_snap.snapshot_id,
                    memory_patch={"amount_cents": 1500},
                    branch_label="replay-refund",
                ),
                replay_source_node=True,
            )

            assert fork_result.status == RunStatus.COMPLETED
            assert [s.node_id for s in fork_result.snapshots] == ["execute_refund", "notify"]
            assert fork_result.snapshots[0].tool_result is not None
            assert fork_result.snapshots[0].tool_result.payload["cents"] == 1500
    finally:
        await db.dispose()
