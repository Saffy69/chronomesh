"""Pydantic v2 request and response DTOs for the ChronoMesh REST API."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import ChaosFaultType, RunStatus, TelemetryMetrics
from app.schemas.healing import (
    BreakerEvent,
    ChaosFaultConfig,
    GuardrailPolicy,
    OracleScorecard,
)
from app.schemas.snapshot import ExecutionEdge, ExecutionNode, StateSnapshot


class ScenarioNodeSummary(BaseModel):
    """Lightweight description of a single node in a registered scenario."""

    model_config = ConfigDict(frozen=True)

    node_id: str
    label: str
    agent_role: str
    default_model_id: str


class ScenarioSummary(BaseModel):
    """Public metadata for a registered ChronoMesh showcase scenario."""

    model_config = ConfigDict(frozen=True)

    scenario_id: str
    name: str
    description: str
    category: str
    default_faults: list[ChaosFaultType] = Field(default_factory=list)
    supported_faults: list[ChaosFaultType] = Field(default_factory=list)
    nodes: list[ScenarioNodeSummary] = Field(default_factory=list)
    default_initial_memory: dict[str, Any] = Field(default_factory=dict)


class ScenarioSourceResponse(BaseModel):
    """Real `@mesh.node` Python SDK source code for a scenario."""

    model_config = ConfigDict(frozen=True)

    scenario_id: str
    name: str
    source_file: str
    source_code: str


class CreateRunRequest(BaseModel):
    """Request payload for launching a new scenario execution run."""

    model_config = ConfigDict(frozen=True)

    scenario_id: str = Field(min_length=1)
    chaos_config: ChaosFaultConfig | None = None
    initial_memory: dict[str, Any] | None = None
    initial_messages: list[dict[str, Any]] | None = None
    load_active_policies: bool = True
    async_mode: bool = False


class RunSummary(BaseModel):
    """Aggregate run metadata and telemetry summary."""

    model_config = ConfigDict(frozen=True)

    run_id: str
    scenario_id: str
    status: RunStatus
    chaos_config: ChaosFaultConfig
    total_cost_usd: float = Field(ge=0.0)
    total_latency_ms: float = Field(ge=0.0)
    total_retries: int = Field(ge=0)
    healed_count: int = Field(ge=0)
    created_at: datetime
    updated_at: datetime


class RunDetailResponse(BaseModel):
    """Complete hydrated DAG tree, telemetry, scorecards, and policies for a run."""

    model_config = ConfigDict(frozen=True)

    run: RunSummary
    nodes: list[ExecutionNode] = Field(default_factory=list)
    snapshots: list[StateSnapshot] = Field(default_factory=list)
    edges: list[ExecutionEdge] = Field(default_factory=list)
    breaker_events: list[BreakerEvent] = Field(default_factory=list)
    scorecards: list[OracleScorecard] = Field(default_factory=list)
    active_policies: list[GuardrailPolicy] = Field(default_factory=list)


class SnapshotDiffEntry(BaseModel):
    """Single key-level delta between a snapshot's memory_state and its parent."""

    model_config = ConfigDict(frozen=True)

    path: str
    kind: Literal["added", "removed", "changed"]
    before: Any = None
    after: Any = None


class SnapshotDetailResponse(BaseModel):
    """Full immutable snapshot payload plus structured memory diff against its parent."""

    model_config = ConfigDict(frozen=True)

    snapshot: StateSnapshot
    parent_snapshot_id: str | None = None
    memory_diff: list[SnapshotDiffEntry] = Field(default_factory=list)


class ManualForkRequest(BaseModel):
    """Developer interactive time-travel request: edit historical state and replay forward."""

    model_config = ConfigDict(frozen=True)

    source_snapshot_id: str = Field(min_length=1)
    memory_patch: dict[str, Any] = Field(default_factory=dict)
    override_model_id: str | None = None
    override_system_instruction: str | None = None
    branch_label: str = Field(default="manual-fork", min_length=1, max_length=64)
    replay_source_node: bool = False
    chaos_config: ChaosFaultConfig | None = None
    load_active_policies: bool = True


class ManualForkResponse(BaseModel):
    """Resulting branch snapshots, edges, and telemetry from an interactive manual fork."""

    model_config = ConfigDict(frozen=True)

    run_id: str
    branch_id: str
    source_snapshot_id: str
    status: RunStatus
    nodes: list[ExecutionNode] = Field(default_factory=list)
    snapshots: list[StateSnapshot] = Field(default_factory=list)
    edges: list[ExecutionEdge] = Field(default_factory=list)
    breaker_events: list[BreakerEvent] = Field(default_factory=list)
    telemetry: TelemetryMetrics


class PolicyResponse(BaseModel):
    """Persisted guardrail policy bundled with its rendered YAML and unified diff."""

    model_config = ConfigDict(frozen=True)

    policy: GuardrailPolicy
    yaml: str
    unified_diff: str


class PolicyToggleRequest(BaseModel):
    """Live runtime enable/disable toggle payload for a guardrail policy."""

    model_config = ConfigDict(frozen=True)

    enabled: bool


class RegressionExportResponse(BaseModel):
    """Downloadable JSON incident fixture and standalone runnable pytest suite."""

    model_config = ConfigDict(frozen=True)

    policy_id: str
    version: int
    scenario_id: str
    target_node_id: str
    fixture: dict[str, Any] = Field(default_factory=dict)
    pytest_code: str
