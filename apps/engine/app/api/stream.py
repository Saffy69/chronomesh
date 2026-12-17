"""Typed Server-Sent Events (SSE) stream endpoint for live agent DAG updates."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator

from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import StreamingResponse

from app.core.events import TERMINAL_STREAM_EVENTS, EventBus, format_sse_frame

router = APIRouter(prefix="/api/v1/runs", tags=["streaming"])

DEFAULT_HEARTBEAT_SECONDS = 15.0


@router.get("/{run_id}/stream")
async def stream_run_events(
    run_id: str,
    request: Request,
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    replay: bool = Query(default=True),
    close_on_terminal: bool = Query(default=True),
) -> StreamingResponse:
    """Stream typed StreamEvent frames for `run_id` with 15-second keepalive pings."""
    event_bus: EventBus = request.app.state.event_bus
    heartbeat_seconds = float(
        getattr(request.app.state, "sse_heartbeat_seconds", DEFAULT_HEARTBEAT_SECONDS)
    )

    async def event_generator() -> AsyncIterator[str]:
        async with event_bus.subscribe(
            run_id,
            replay_history=replay,
            last_event_id=last_event_id,
        ) as sub:
            for past_event in sub.replay:
                yield format_sse_frame(past_event)
                if close_on_terminal and past_event.event_type in TERMINAL_STREAM_EVENTS:
                    return

            if sub.closed:
                return

            while True:
                if await request.is_disconnected():
                    return

                try:
                    item = await asyncio.wait_for(sub.queue.get(), timeout=heartbeat_seconds)
                except TimeoutError:
                    # Keep reverse proxies (Vercel/Railway/Fly/Nginx) from dropping idle streams.
                    yield ": ping\n\n"
                    continue

                if item is None:
                    return

                yield format_sse_frame(item)
                if close_on_terminal and item.event_type in TERMINAL_STREAM_EVENTS:
                    return

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
