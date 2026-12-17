"""Deterministic SHA-256 content addressing and copy-on-write snapshot cloning."""

from __future__ import annotations

import copy
import hashlib
import hmac
import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from enum import Enum
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel

from app.schemas.common import (
    BranchKind,
    NodeStatus,
    TelemetryMetrics,
    ToolCallRecord,
    ToolResultRecord,
    utc_now,
)
from app.schemas.snapshot import ExecutionNode, StateSnapshot


@dataclass(slots=True)
class ClonedState:
    """Isolated deep copy of an ancestor snapshot's mutable working state."""

    source_snapshot_id: str
    source_step_index: int
    model_id: str
    messages: list[dict[str, Any]]
    memory_state: dict[str, Any]


def _normalize_for_hash(value: Any) -> Any:
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, BaseModel):
        return _normalize_for_hash(value.model_dump(mode="json"))
    if isinstance(value, datetime):
        normalized_dt = value.astimezone(UTC) if value.tzinfo else value.replace(tzinfo=UTC)
        return normalized_dt.isoformat()
    if isinstance(value, (Decimal, UUID)):
        return str(value)
    if isinstance(value, Mapping):
        return {str(k): _normalize_for_hash(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_normalize_for_hash(item) for item in value]
    if isinstance(value, (set, frozenset)):
        normalized_items = [_normalize_for_hash(item) for item in value]
        return sorted(
            normalized_items,
            key=lambda item: json.dumps(item, sort_keys=True, separators=(",", ":")),
        )
    raise TypeError(f"Unsupported type for canonical snapshot hashing: {type(value).__name__}")


def canonical_json(data: Any) -> str:
    """Serialize any JSON-compatible structure into a deterministic compact string."""
    normalized = _normalize_for_hash(data)
    return json.dumps(normalized, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def compute_content_hash(
    *,
    node_id: str,
    agent_role: str,
    model_id: str,
    status: NodeStatus,
    messages: list[dict[str, Any]],
    memory_state: Mapping[str, Any],
    tool_call: ToolCallRecord | None = None,
    tool_result: ToolResultRecord | None = None,
    error_message: str | None = None,
) -> str:
    """Compute a 64-char SHA-256 digest over a snapshot's semantic state.

    Transient execution identifiers (snapshot_id, run_id, branch_id, timestamps,
    and wall-clock telemetry) are excluded so identical logical states always
    resolve to the same content hash across replays and branches.
    """
    payload = {
        "node_id": node_id,
        "agent_role": agent_role,
        "model_id": model_id,
        "status": status.value,
        "messages": messages,
        "memory_state": dict(memory_state),
        "tool_call": tool_call.model_dump(mode="json") if tool_call is not None else None,
        "tool_result": tool_result.model_dump(mode="json") if tool_result is not None else None,
        "error_message": error_message,
    }
    encoded = canonical_json(payload).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def verify_snapshot_integrity(snapshot: StateSnapshot) -> bool:
    """Recompute the semantic content hash and verify it matches the stored digest."""
    expected = compute_content_hash(
        node_id=snapshot.node_id,
        agent_role=snapshot.agent_role,
        model_id=snapshot.model_id,
        status=snapshot.status,
        messages=snapshot.messages,
        memory_state=snapshot.memory_state,
        tool_call=snapshot.tool_call,
        tool_result=snapshot.tool_result,
        error_message=snapshot.error_message,
    )
    return hmac.compare_digest(expected, snapshot.content_hash)


def _deep_merge(target: dict[str, Any], patch: Mapping[str, Any]) -> dict[str, Any]:
    for key, value in patch.items():
        existing = target.get(key)
        if isinstance(existing, dict) and isinstance(value, Mapping):
            _deep_merge(existing, value)
        else:
            target[key] = copy.deepcopy(value)
    return target


def clone_snapshot_state(
    snapshot: StateSnapshot,
    *,
    memory_patch: Mapping[str, Any] | None = None,
    override_model_id: str | None = None,
    override_system_instruction: str | None = None,
) -> ClonedState:
    """Create a deep copy-on-write state clone from an immutable ancestor snapshot."""
    cloned_messages: list[dict[str, Any]] = copy.deepcopy(snapshot.messages)
    cloned_memory: dict[str, Any] = copy.deepcopy(snapshot.memory_state)

    if memory_patch:
        _deep_merge(cloned_memory, memory_patch)

    if override_system_instruction is not None:
        if cloned_messages and cloned_messages[0].get("role") == "system":
            cloned_messages[0]["content"] = override_system_instruction
        else:
            cloned_messages.insert(
                0,
                {"role": "system", "content": override_system_instruction},
            )

    return ClonedState(
        source_snapshot_id=snapshot.snapshot_id,
        source_step_index=snapshot.step_index,
        model_id=override_model_id or snapshot.model_id,
        messages=cloned_messages,
        memory_state=cloned_memory,
    )


def build_snapshot(
    *,
    run_id: str,
    node_id: str,
    agent_role: str,
    step_index: int,
    messages: list[dict[str, Any]] | None = None,
    memory_state: Mapping[str, Any] | None = None,
    parent_snapshot_id: str | None = None,
    branch_id: str = "main",
    branch_kind: BranchKind = BranchKind.MAIN,
    model_id: str = "deterministic-local",
    status: NodeStatus = NodeStatus.HEALTHY,
    tool_call: ToolCallRecord | None = None,
    tool_result: ToolResultRecord | None = None,
    telemetry: TelemetryMetrics | None = None,
    error_message: str | None = None,
    snapshot_id: str | None = None,
    created_at: datetime | None = None,
) -> StateSnapshot:
    """Construct an immutable, content-addressed StateSnapshot with isolated state copies."""
    # Deep-copy mutable containers so caller mutations after checkpointing
    # can never leak into a persisted snapshot.
    frozen_messages: list[dict[str, Any]] = copy.deepcopy(messages) if messages else []
    frozen_memory: dict[str, Any] = copy.deepcopy(dict(memory_state)) if memory_state else {}
    frozen_tool_call = tool_call.model_copy(deep=True) if tool_call is not None else None
    frozen_tool_result = tool_result.model_copy(deep=True) if tool_result is not None else None
    frozen_telemetry = (
        telemetry.model_copy(deep=True) if telemetry is not None else TelemetryMetrics()
    )

    digest = compute_content_hash(
        node_id=node_id,
        agent_role=agent_role,
        model_id=model_id,
        status=status,
        messages=frozen_messages,
        memory_state=frozen_memory,
        tool_call=frozen_tool_call,
        tool_result=frozen_tool_result,
        error_message=error_message,
    )

    return StateSnapshot(
        snapshot_id=snapshot_id or f"snap_{uuid4().hex[:12]}",
        content_hash=digest,
        run_id=run_id,
        parent_snapshot_id=parent_snapshot_id,
        branch_id=branch_id,
        branch_kind=branch_kind,
        step_index=step_index,
        node_id=node_id,
        agent_role=agent_role,
        model_id=model_id,
        status=status,
        messages=frozen_messages,
        memory_state=frozen_memory,
        tool_call=frozen_tool_call,
        tool_result=frozen_tool_result,
        telemetry=frozen_telemetry,
        error_message=error_message,
        created_at=created_at or utc_now(),
    )


def snapshot_to_execution_node(
    snapshot: StateSnapshot,
    *,
    label: str | None = None,
    branch_lane: int = 0,
) -> ExecutionNode:
    """Project a full StateSnapshot into a lightweight DAG canvas node."""
    return ExecutionNode(
        snapshot_id=snapshot.snapshot_id,
        content_hash=snapshot.content_hash,
        run_id=snapshot.run_id,
        branch_id=snapshot.branch_id,
        branch_kind=snapshot.branch_kind,
        branch_lane=branch_lane,
        step_index=snapshot.step_index,
        node_id=snapshot.node_id,
        label=label or snapshot.node_id,
        agent_role=snapshot.agent_role,
        model_id=snapshot.model_id,
        status=snapshot.status,
        telemetry=snapshot.telemetry,
        error_message=snapshot.error_message,
    )
