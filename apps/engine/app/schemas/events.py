"""Typed Server-Sent Events (SSE) and system health response schemas."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import StreamEventType, utc_now


class StreamEvent(BaseModel):
    """Canonical SSE event frame emitted on `/api/v1/runs/{run_id}/stream`."""

    model_config = ConfigDict(frozen=True)

    event_id: str = Field(min_length=1)
    run_id: str = Field(min_length=1)
    timestamp_iso: str = Field(default_factory=lambda: utc_now().isoformat())
    event_type: StreamEventType
    branch_id: str = Field(default="main", min_length=1)
    snapshot_id: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class HealthResponse(BaseModel):
    """Structured liveness & readiness response from `/healthz`."""

    model_config = ConfigDict(frozen=True)

    status: str = Field(pattern="^(ok|degraded)$")
    service: str
    version: str
    env: str
    db_connected: bool
    db_journal_mode: str
    deterministic_fallback_enabled: bool
    uptime_seconds: float = Field(ge=0.0)
    daily_budget_usd: float = Field(default=5.0, ge=0.0)
    daily_spend_usd: float = Field(default=0.0, ge=0.0)
    daily_budget_remaining_usd: float = Field(default=5.0, ge=0.0)
    budget_fallback_active: bool = False
    rate_limit_enabled: bool = True
    llm_mode: Literal["live_llm", "deterministic_replay"] = "deterministic_replay"
    active_llm_provider: str = "deterministic-fixture"
    active_llm_model: str = "gemini-2.5-flash"
