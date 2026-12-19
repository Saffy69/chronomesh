"""Shared enums and value objects for the ChronoMesh control-plane domain."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


def utc_now() -> datetime:
    """Return a timezone-aware UTC timestamp."""
    return datetime.now(UTC)


class RunStatus(StrEnum):
    """Lifecycle status of an agent execution run."""

    PENDING = "pending"
    RUNNING = "running"
    HEALING = "healing"
    COMPLETED = "completed"
    ESCALATED = "escalated"
    FAILED = "failed"


class NodeStatus(StrEnum):
    """Execution status of a single checkpointed DAG node."""

    RUNNING = "running"
    HEALTHY = "healthy"
    BREAKER_TRIPPED = "breaker_tripped"
    FORK_RUNNING = "fork_running"
    PROMOTED = "promoted"
    REJECTED = "rejected"
    FAILED = "failed"


class BranchKind(StrEnum):
    """Semantic role of an execution branch in the time-travel DAG."""

    MAIN = "main"
    COUNTERFACTUAL = "counterfactual"
    MANUAL_FORK = "manual_fork"


class EdgeKind(StrEnum):
    """Visual and semantic edge relationship between two snapshots."""

    SEQUENTIAL = "sequential"
    REWIND = "rewind"
    COUNTERFACTUAL_FORK = "counterfactual_fork"
    PROMOTED_MERGE = "promoted_merge"
    MANUAL_FORK = "manual_fork"


class ChaosFaultType(StrEnum):
    """Deterministic production fault modes injectable via the Chaos Proxy."""

    SCHEMA_DRIFT = "schema_drift"
    HTTP_429_STORM = "http_429_storm"
    CONTEXT_POISONING = "context_poisoning"
    IDEMPOTENCY_RACE = "idempotency_race"


class BreakerReason(StrEnum):
    """Deterministic anomaly class that tripped the circuit breaker."""

    SCHEMA_VIOLATION = "schema_violation"
    TOOL_HTTP_ERROR = "tool_http_error"
    SEMANTIC_LOOP = "semantic_loop"
    BUDGET_EXCEEDED = "budget_exceeded"
    LATENCY_TIMEOUT = "latency_timeout"
    INVARIANT_VIOLATION = "invariant_violation"
    CONTEXT_OVERFLOW = "context_overflow"


class PolicyType(StrEnum):
    """Structured runtime guardrail rule categories synthesized by ChronoMesh."""

    PRE_TOOL_ADAPTER = "pre_tool_adapter"
    PROVIDER_FAILOVER = "provider_failover"
    CONTEXT_COMPACTION = "context_compaction"
    IDEMPOTENCY_GUARD = "idempotency_guard"
    SQL_READ_ONLY_GUARD = "sql_read_only_guard"


class BranchOutcome(StrEnum):
    """Deterministic Oracle verdict for a counterfactual branch."""

    PROMOTED = "promoted"
    REJECTED = "rejected"
    FAILED = "failed"


class StreamEventType(StrEnum):
    """Typed Server-Sent Event lifecycle taxonomy."""

    RUN_STARTED = "run.started"
    NODE_STARTED = "node.started"
    NODE_CHECKPOINTED = "node.checkpointed"
    BREAKER_TRIPPED = "breaker.tripped"
    REWIND_SELECTED = "rewind.selected"
    FORK_SPAWNED = "fork.spawned"
    ORACLE_SCORED = "oracle.scored"
    POLICY_PATCHED = "policy.patched"
    RUN_COMPLETED = "run.completed"
    RUN_ESCALATED = "run.escalated"


class TelemetryMetrics(BaseModel):
    """Measured token, cost, latency, and execution-mode provenance for a node or run."""

    model_config = ConfigDict(frozen=True)

    input_tokens: int = Field(default=0, ge=0)
    output_tokens: int = Field(default=0, ge=0)
    cost_usd: float = Field(default=0.0, ge=0.0)
    latency_ms: float = Field(default=0.0, ge=0.0)
    retries: int = Field(default=0, ge=0)
    execution_mode: Literal["live_llm", "deterministic_replay"] = "deterministic_replay"
    llm_provider: str = "deterministic-fixture"


class ToolCallRecord(BaseModel):
    """Structured record of an agent tool invocation."""

    model_config = ConfigDict(frozen=True)

    tool_name: str = Field(min_length=1)
    raw_args: dict[str, Any] = Field(default_factory=dict)
    normalized_args: dict[str, Any] = Field(default_factory=dict)
    applied_policy_ids: list[str] = Field(default_factory=list)


class ToolResultRecord(BaseModel):
    """Structured outcome of an executed tool call."""

    model_config = ConfigDict(frozen=True)

    ok: bool
    status_code: int = Field(default=200)
    payload: dict[str, Any] = Field(default_factory=dict)
    error_type: str | None = None
    error_message: str | None = None
    latency_ms: float = Field(default=0.0, ge=0.0)
