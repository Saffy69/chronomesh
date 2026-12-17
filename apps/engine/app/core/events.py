"""In-memory async pub/sub event bus for typed ChronoMesh SSE streams."""

from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass
from typing import Any
from uuid import uuid4

from app.core.dag_runner import BreakerHook, CheckpointHook, NodeContext, NodeStartedHook
from app.schemas.common import StreamEventType
from app.schemas.events import StreamEvent
from app.schemas.healing import BreakerEvent
from app.schemas.snapshot import ExecutionEdge, StateSnapshot

TERMINAL_STREAM_EVENTS: frozenset[StreamEventType] = frozenset(
    {StreamEventType.RUN_COMPLETED, StreamEventType.RUN_ESCALATED}
)


def format_sse_frame(event: StreamEvent) -> str:
    """Serialize a typed StreamEvent into a standard SSE wire frame."""
    return (
        f"id: {event.event_id}\n"
        f"event: {event.event_type.value}\n"
        f"data: {event.model_dump_json()}\n\n"
    )


@dataclass(slots=True)
class RunSubscription:
    """Active subscriber handle containing replay backlog and live async queue."""

    replay: list[StreamEvent]
    queue: asyncio.Queue[StreamEvent | None]
    closed: bool = False


class EventBus:
    """Per-run async event bus with replay buffer for late-joining SSE clients."""

    def __init__(self, *, max_history_per_run: int = 512, queue_maxsize: int = 256) -> None:
        self._max_history = max_history_per_run
        self._queue_maxsize = queue_maxsize
        self._history: dict[str, deque[StreamEvent]] = {}
        self._subscribers: dict[str, set[asyncio.Queue[StreamEvent | None]]] = {}
        self._closed_runs: set[str] = set()

    def publish(self, event: StreamEvent) -> StreamEvent:
        """Record an event in run history and fan it out to all live subscribers."""
        history = self._history.setdefault(event.run_id, deque(maxlen=self._max_history))
        history.append(event)

        for queue in list(self._subscribers.get(event.run_id, ())):
            if queue.full():
                # Drop oldest unread event rather than blocking the execution engine.
                with suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            queue.put_nowait(event)

        return event

    def emit(
        self,
        *,
        run_id: str,
        event_type: StreamEventType,
        branch_id: str = "main",
        snapshot_id: str | None = None,
        payload: Mapping[str, Any] | None = None,
    ) -> StreamEvent:
        """Build, validate, and publish a canonical StreamEvent."""
        event = StreamEvent(
            event_id=f"evt_{uuid4().hex[:12]}",
            run_id=run_id,
            event_type=event_type,
            branch_id=branch_id,
            snapshot_id=snapshot_id,
            payload=dict(payload) if payload is not None else {},
        )
        return self.publish(event)

    def close_run(self, run_id: str) -> None:
        """Mark a run stream closed and notify active subscribers with a None sentinel."""
        self._closed_runs.add(run_id)
        for queue in list(self._subscribers.get(run_id, ())):
            if queue.full():
                with suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            queue.put_nowait(None)

    def is_run_closed(self, run_id: str) -> bool:
        """Return True if `close_run` has been called for `run_id`."""
        return run_id in self._closed_runs

    def get_history(self, run_id: str, *, last_event_id: str | None = None) -> list[StreamEvent]:
        """Return buffered events for `run_id`, optionally sliced after `last_event_id`."""
        events = list(self._history.get(run_id, ()))
        if last_event_id is None:
            return events
        for idx, ev in enumerate(events):
            if ev.event_id == last_event_id:
                return events[idx + 1 :]
        return events

    def subscriber_count(self, run_id: str) -> int:
        """Return the number of active subscribers listening to `run_id`."""
        return len(self._subscribers.get(run_id, ()))

    @asynccontextmanager
    async def subscribe(
        self,
        run_id: str,
        *,
        replay_history: bool = True,
        last_event_id: str | None = None,
    ) -> AsyncIterator[RunSubscription]:
        """Register a live subscriber queue and clean it up automatically on exit."""
        queue: asyncio.Queue[StreamEvent | None] = asyncio.Queue(maxsize=self._queue_maxsize)
        replay = (
            self.get_history(run_id, last_event_id=last_event_id) if replay_history else []
        )
        closed = run_id in self._closed_runs

        subscribers = self._subscribers.setdefault(run_id, set())
        if not closed:
            subscribers.add(queue)

        subscription = RunSubscription(replay=replay, queue=queue, closed=closed)
        try:
            yield subscription
        finally:
            subscribers.discard(queue)
            if not subscribers:
                self._subscribers.pop(run_id, None)


def make_runner_event_hooks(
    event_bus: EventBus,
) -> tuple[NodeStartedHook, CheckpointHook, BreakerHook]:
    """Create DAGRunner lifecycle hooks that publish typed StreamEvents to `event_bus`."""

    async def on_node_started(ctx: NodeContext) -> None:
        event_bus.emit(
            run_id=ctx.run_id,
            event_type=StreamEventType.NODE_STARTED,
            branch_id=ctx.branch_id,
            snapshot_id=ctx.parent_snapshot_id,
            payload={
                "node_id": ctx.node_id,
                "agent_role": ctx.agent_role,
                "model_id": ctx.model_id,
                "step_index": ctx.step_index,
                "branch_kind": ctx.branch_kind.value,
            },
        )

    async def on_checkpoint(snapshot: StateSnapshot, edge: ExecutionEdge | None) -> None:
        event_bus.emit(
            run_id=snapshot.run_id,
            event_type=StreamEventType.NODE_CHECKPOINTED,
            branch_id=snapshot.branch_id,
            snapshot_id=snapshot.snapshot_id,
            payload={
                "node_id": snapshot.node_id,
                "status": snapshot.status.value,
                "step_index": snapshot.step_index,
                "content_hash": snapshot.content_hash,
                "edge_id": edge.edge_id if edge is not None else None,
                "edge_kind": edge.edge_kind.value if edge is not None else None,
                "telemetry": snapshot.telemetry.model_dump(),
            },
        )

    async def on_breaker_tripped(event: BreakerEvent, snapshot: StateSnapshot) -> None:
        event_bus.emit(
            run_id=event.run_id,
            event_type=StreamEventType.BREAKER_TRIPPED,
            branch_id=snapshot.branch_id,
            snapshot_id=event.snapshot_id,
            payload=event.model_dump(mode="json"),
        )

    return on_node_started, on_checkpoint, on_breaker_tripped
