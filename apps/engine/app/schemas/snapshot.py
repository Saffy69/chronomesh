"""Immutable content-addressed state snapshot and DAG topology schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import (
    BranchKind,
    EdgeKind,
    NodeStatus,
    TelemetryMetrics,
    ToolCallRecord,
    ToolResultRecord,
    utc_now,
)


class StateSnapshot(BaseModel):
    """Immutable, content-addressed checkpoint of an agent workflow step."""

    model_config = ConfigDict(frozen=True)

    snapshot_id: str = Field(min_length=1)
    content_hash: str = Field(min_length=64, max_length=64)
    run_id: str = Field(min_length=1)
    parent_snapshot_id: str | None = None
    branch_id: str = Field(default="main", min_length=1)
    branch_kind: BranchKind = BranchKind.MAIN
    step_index: int = Field(ge=0)
    node_id: str = Field(min_length=1)
    agent_role: str = Field(min_length=1)
    model_id: str = Field(default="deterministic-local")
    status: NodeStatus = NodeStatus.HEALTHY
    messages: list[dict[str, Any]] = Field(default_factory=list)
    memory_state: dict[str, Any] = Field(default_factory=dict)
    tool_call: ToolCallRecord | None = None
    tool_result: ToolResultRecord | None = None
    telemetry: TelemetryMetrics = Field(default_factory=TelemetryMetrics)
    error_message: str | None = None
    created_at: datetime = Field(default_factory=utc_now)


class ExecutionNode(BaseModel):
    """Lightweight DAG canvas projection of a checkpointed snapshot."""

    model_config = ConfigDict(frozen=True)

    snapshot_id: str
    content_hash: str
    run_id: str
    branch_id: str
    branch_kind: BranchKind
    branch_lane: int = Field(default=0)
    step_index: int = Field(ge=0)
    node_id: str
    label: str
    agent_role: str
    model_id: str
    status: NodeStatus
    telemetry: TelemetryMetrics
    error_message: str | None = None


class ExecutionEdge(BaseModel):
    """Directed edge linking two snapshots in the time-travel execution tree."""

    model_config = ConfigDict(frozen=True)

    edge_id: str = Field(min_length=1)
    run_id: str = Field(min_length=1)
    source_snapshot_id: str = Field(min_length=1)
    target_snapshot_id: str = Field(min_length=1)
    edge_kind: EdgeKind = EdgeKind.SEQUENTIAL
    label: str | None = None


class StateMutationRequest(BaseModel):
    """Developer time-travel request to mutate a historical snapshot and fork forward."""

    model_config = ConfigDict(frozen=True)

    source_snapshot_id: str = Field(min_length=1)
    memory_patch: dict[str, Any] = Field(default_factory=dict)
    override_model_id: str | None = None
    override_system_instruction: str | None = None
    branch_label: str = Field(default="manual-fork", min_length=1, max_length=64)
