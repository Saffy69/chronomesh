"""Shared scenario definition contract and guardrail policy lookup helpers."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.core.breaker import CircuitBreaker
from app.core.chaos import ChaosFaultProxy
from app.core.dag_runner import NodeContext
from app.core.events import EventBus
from app.core.oracle import DeterministicOracle
from app.schemas.common import ChaosFaultType, PolicyType
from app.schemas.healing import GuardrailPolicy
from app.sdk.decorators import ChronoMeshWorkflow


@dataclass(frozen=True, slots=True)
class ScenarioDefinition:
    """Declarative bundle wiring a real @mesh.node workflow with its breaker and oracle."""

    scenario_id: str
    name: str
    description: str
    category: str
    default_faults: tuple[ChaosFaultType, ...]
    supported_faults: tuple[ChaosFaultType, ...]
    default_initial_memory: Mapping[str, Any]
    default_initial_messages: tuple[dict[str, Any], ...]
    source_file: Path
    build_workflow: Callable[[ChaosFaultProxy | None], ChronoMeshWorkflow]
    build_breaker: Callable[[], CircuitBreaker]
    build_oracle: Callable[[EventBus | None], DeterministicOracle]

    def read_source_code(self) -> str:
        """Return the real Python SDK source code for inspection in the UI."""
        return self.source_file.read_text(encoding="utf-8")


def find_active_policy(
    ctx: NodeContext,
    policy_type: PolicyType,
    *,
    node_id: str | None = None,
) -> GuardrailPolicy | None:
    """Return the first enabled policy matching `policy_type` and `node_id` (or wildcard `*`)."""
    target = node_id or ctx.node_id
    for policy in ctx.active_policies:
        if not policy.enabled:
            continue
        if policy.policy_type != policy_type:
            continue
        if policy.target_node_id in (target, "*"):
            return policy
    return None
