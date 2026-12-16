"""Schemas for Chaos Injection, Circuit Breakers, Counterfactual Forks, Oracle, and Policies."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import (
    BranchOutcome,
    BreakerReason,
    ChaosFaultType,
    PolicyType,
    utc_now,
)


class ChaosFaultConfig(BaseModel):
    """Toggleable deterministic fault injection configuration for live testing."""

    model_config = ConfigDict(frozen=True)

    enabled_faults: list[ChaosFaultType] = Field(default_factory=list)
    target_node_id: str | None = None
    inject_on_attempt: int = Field(default=1, ge=1)


class BreakerEvent(BaseModel):
    """Immutable record emitted when a deterministic circuit breaker halts execution."""

    model_config = ConfigDict(frozen=True)

    breaker_id: str = Field(min_length=1)
    run_id: str = Field(min_length=1)
    snapshot_id: str = Field(min_length=1)
    node_id: str = Field(min_length=1)
    reason: BreakerReason
    invariant_name: str = Field(min_length=1)
    diagnostic_summary: str = Field(min_length=1)
    observed_value: dict[str, Any] = Field(default_factory=dict)
    expected_contract: dict[str, Any] = Field(default_factory=dict)
    recommended_rewind_depth: int = Field(default=1, ge=0, le=5)
    tripped_at: datetime = Field(default_factory=utc_now)


class OracleCheckResult(BaseModel):
    """Single deterministic verification predicate evaluated by the Oracle."""

    model_config = ConfigDict(frozen=True)

    check_name: str = Field(min_length=1)
    category: str = Field(pattern="^(schema|invariant|dry_run|budget)$")
    passed: bool
    detail: str = Field(min_length=1)


class OracleScorecard(BaseModel):
    """Transparent deterministic verification scorecard for a counterfactual branch."""

    model_config = ConfigDict(frozen=True)

    branch_id: str = Field(min_length=1)
    strategy_name: str = Field(min_length=1)
    snapshot_id: str = Field(min_length=1)
    schema_valid: bool
    invariants_passed: bool
    dry_run_passed: bool
    checks: list[OracleCheckResult] = Field(default_factory=list)
    latency_ms: float = Field(ge=0.0)
    cost_usd: float = Field(ge=0.0)
    pareto_score: float = Field(ge=0.0)
    outcome: BranchOutcome


class CounterfactualBranch(BaseModel):
    """Parallel remediation branch spawned from a rewound ancestor snapshot."""

    model_config = ConfigDict(frozen=True)

    branch_id: str = Field(min_length=1)
    run_id: str = Field(min_length=1)
    parent_snapshot_id: str = Field(min_length=1)
    strategy_name: str = Field(min_length=1)
    hypothesis: str = Field(min_length=1)
    resulting_snapshot_id: str | None = None
    scorecard: OracleScorecard | None = None


class GuardrailPolicy(BaseModel):
    """Typed, inspectable, toggleable runtime guardrail synthesized from a healed run."""

    model_config = ConfigDict(frozen=True)

    policy_id: str = Field(min_length=1)
    version: int = Field(default=1, ge=1)
    scenario_id: str = Field(min_length=1)
    target_node_id: str = Field(min_length=1)
    policy_type: PolicyType
    name: str = Field(min_length=1)
    description: str = Field(min_length=1)
    enabled: bool = True
    rule_spec: dict[str, Any] = Field(default_factory=dict)
    source_run_id: str | None = None
    source_breaker_reason: BreakerReason | None = None
    regression_fixture: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime = Field(default_factory=utc_now)
