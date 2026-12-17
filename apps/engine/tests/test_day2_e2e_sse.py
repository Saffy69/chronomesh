"""Day 2 exit-gate E2E tests: Chaos fault -> Breaker halt -> Immutable snapshot -> SSE stream."""

from __future__ import annotations

import asyncio
from pathlib import Path

import httpx
import pytest

from app.config import Settings
from app.core.breaker import CircuitBreaker
from app.core.chaos import ChaosFaultProxy
from app.core.dag_runner import DAGRunner, NodeContext, NodeOutput
from app.core.events import EventBus, make_runner_event_hooks
from app.core.snapshot import verify_snapshot_integrity
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.main import create_app
from app.schemas import (
    BreakerReason,
    ChaosFaultConfig,
    ChaosFaultType,
    NodeStatus,
    RunStatus,
    StreamEvent,
    StreamEventType,
)
from app.sdk import ChronoMeshWorkflow


def _parse_sse_frames(raw_body: str) -> tuple[list[StreamEvent], int]:
    """Parse raw SSE wire text into validated StreamEvent objects and heartbeat ping count."""
    events: list[StreamEvent] = []
    ping_count = 0
    blocks = [chunk.strip() for chunk in raw_body.split("\n\n") if chunk.strip()]
    for block in blocks:
        if block == ": ping":
            ping_count += 1
            continue
        data_line = next((line for line in block.splitlines() if line.startswith("data: ")), None)
        if data_line is not None:
            events.append(StreamEvent.model_validate_json(data_line[6:]))
    return events, ping_count


@pytest.mark.asyncio
async def test_e2e_chaos_fault_trips_breaker_persists_snapshot_and_streams_sse(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "day2_e2e.db"
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        seed_showcase_on_startup=False,
    )
    app = create_app(settings)

    async with app.router.lifespan_context(app):
        db: DatabaseManager = app.state.db
        event_bus: EventBus = app.state.event_bus
        app.state.sse_heartbeat_seconds = 0.05

        chaos_cfg = ChaosFaultConfig(
            enabled_faults=[ChaosFaultType.SCHEMA_DRIFT],
            target_node_id="execute_refund",
        )
        chaos = ChaosFaultProxy(chaos_cfg)
        mesh = ChronoMeshWorkflow(scenario_id="finops_refund", name="FinOps Refund Swarm")

        @mesh.node(node_id="validate_order", role="validator", label="Validate Order")
        async def validate_order(ctx: NodeContext) -> NodeOutput:
            ctx.add_message("assistant", "Order ord_778 verified for $42.50 refund")
            ctx.record_usage(input_tokens=180, output_tokens=45)
            return NodeOutput(memory_updates={"order_id": "ord_778", "amount": 42.50})

        @mesh.node(node_id="execute_refund", role="executor", label="Execute Refund")
        async def execute_refund(ctx: NodeContext) -> NodeOutput:
            args = {
                "order_id": ctx.memory_state["order_id"],
                "amount": ctx.memory_state["amount"],
            }
            ctx.record_tool_call("stripe_refund", args)
            outcome = chaos.intercept_tool_call(
                node_id=ctx.node_id,
                tool_name="stripe_refund",
                args=args,
                active_policies=ctx.active_policies,
            )
            if outcome.injected and outcome.tool_result is not None:
                ctx.tool_result = outcome.tool_result
                return NodeOutput()
            ctx.record_tool_result(ok=True, status_code=200, payload={"refund_id": "re_1"})
            return NodeOutput(memory_updates={"refunded": True})

        @mesh.node(node_id="notify_customer", role="notifier", label="Notify Customer")
        async def notify_customer(ctx: NodeContext) -> NodeOutput:
            return NodeOutput(memory_updates={"notified": True})

        run_id = "run_day2_e2e_01"
        on_started, on_checkpoint, on_breaker = make_runner_event_hooks(event_bus)

        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            runner = DAGRunner(
                repo,
                breaker=CircuitBreaker(),
                on_node_started=on_started,
                on_checkpoint=on_checkpoint,
                on_breaker_tripped=on_breaker,
            )
            event_bus.emit(
                run_id=run_id,
                event_type=StreamEventType.RUN_STARTED,
                payload={"scenario_id": mesh.scenario_id},
            )
            result = await runner.run_workflow(
                mesh,
                run_id=run_id,
                chaos_config=chaos_cfg,
            )
            event_bus.close_run(run_id)

        # 1. Runner halted right at the tripped node without reaching notify_customer
        assert result.status == RunStatus.HEALING
        assert [s.node_id for s in result.snapshots] == ["validate_order", "execute_refund"]
        assert result.snapshots[0].status == NodeStatus.HEALTHY
        assert result.snapshots[1].status == NodeStatus.BREAKER_TRIPPED
        assert len(result.breaker_events) == 1
        assert result.breaker_events[0].reason == BreakerReason.SCHEMA_VIOLATION

        # 2. Immutable snapshots & breaker event are durably persisted in SQLite-WAL
        async with db.session() as session:
            repo = ControlPlaneRepository(session)
            persisted_snaps = await repo.list_run_snapshots(run_id)
            persisted_breakers = await repo.list_run_breaker_events(run_id)
            assert len(persisted_snaps) == 2
            assert all(verify_snapshot_integrity(snap) for snap in persisted_snaps)
            assert len(persisted_breakers) == 1
            assert persisted_breakers[0].snapshot_id == persisted_snaps[1].snapshot_id

        # 3. Typed SSE endpoint streams the full replay with canonical StreamEvent frames
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get(f"/api/v1/runs/{run_id}/stream")
            assert resp.status_code == 200
            assert resp.headers["content-type"].startswith("text/event-stream")
            assert resp.headers["x-accel-buffering"] == "no"

            streamed_events, _ = _parse_sse_frames(resp.text)
            event_types = [ev.event_type for ev in streamed_events]
            assert event_types == [
                StreamEventType.RUN_STARTED,
                StreamEventType.NODE_STARTED,
                StreamEventType.NODE_CHECKPOINTED,
                StreamEventType.NODE_STARTED,
                StreamEventType.NODE_CHECKPOINTED,
                StreamEventType.BREAKER_TRIPPED,
            ]

            # Verify Last-Event-ID resumes cleanly after the first checkpoint
            resume_after = streamed_events[2].event_id
            resumed = await client.get(
                f"/api/v1/runs/{run_id}/stream",
                headers={"Last-Event-ID": resume_after},
            )
            resumed_events, _ = _parse_sse_frames(resumed.text)
            assert [ev.event_type for ev in resumed_events] == [
                StreamEventType.NODE_STARTED,
                StreamEventType.NODE_CHECKPOINTED,
                StreamEventType.BREAKER_TRIPPED,
            ]


@pytest.mark.asyncio
async def test_sse_stream_emits_keepalive_ping_and_live_events(tmp_path: Path) -> None:
    db_file = tmp_path / "day2_sse_ping.db"
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        seed_showcase_on_startup=False,
    )
    app = create_app(settings)

    async with app.router.lifespan_context(app):
        event_bus: EventBus = app.state.event_bus
        app.state.sse_heartbeat_seconds = 0.03
        run_id = "run_live_ping"

        async def producer() -> None:
            await asyncio.sleep(0.08)
            event_bus.emit(
                run_id=run_id,
                event_type=StreamEventType.RUN_COMPLETED,
                payload={"status": "completed"},
            )

        producer_task = asyncio.create_task(producer())
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get(f"/api/v1/runs/{run_id}/stream")
            assert resp.status_code == 200
            events, ping_count = _parse_sse_frames(resp.text)

        await producer_task
        assert ping_count >= 1
        assert len(events) == 1
        assert events[0].event_type == StreamEventType.RUN_COMPLETED
