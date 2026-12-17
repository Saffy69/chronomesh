"""Unit tests for SHA-256 content addressing and copy-on-write snapshot cloning."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.core.snapshot import (
    build_snapshot,
    canonical_json,
    clone_snapshot_state,
    snapshot_to_execution_node,
    verify_snapshot_integrity,
)
from app.schemas.common import (
    BranchKind,
    NodeStatus,
    TelemetryMetrics,
    ToolCallRecord,
    ToolResultRecord,
)


def test_canonical_json_is_independent_of_dict_key_order() -> None:
    a = {"z": 1, "a": {"second": True, "first": [3, 2, 1]}, "m": {"x", "y"}}
    b = {"a": {"first": [3, 2, 1], "second": True}, "m": {"y", "x"}, "z": 1}
    assert canonical_json(a) == canonical_json(b)


def test_snapshot_content_hash_is_deterministic_across_runs_and_telemetry() -> None:
    snap_a = build_snapshot(
        run_id="run_alpha",
        snapshot_id="snap_alpha_1",
        branch_id="main",
        node_id="issue_refund",
        agent_role="finops-executor",
        step_index=1,
        model_id="gemini-2.5-flash",
        messages=[{"role": "user", "content": "Refund order #42"}],
        memory_state={"order_id": "ord_42", "meta": {"currency": "USD", "amount": 49.99}},
        tool_call=ToolCallRecord(
            tool_name="stripe_refund",
            raw_args={"amount": 49.99, "order_id": "ord_42"},
            normalized_args={"order_id": "ord_42", "amount": 49.99},
        ),
        tool_result=ToolResultRecord(ok=True, status_code=200, payload={"refund_id": "re_1"}),
        telemetry=TelemetryMetrics(input_tokens=100, output_tokens=50, latency_ms=12.4),
        created_at=datetime(2026, 12, 17, 10, 0, tzinfo=UTC),
    )

    # Identical semantic state, but different key order, IDs, branch, timestamp, and telemetry.
    snap_b = build_snapshot(
        run_id="run_beta",
        snapshot_id="snap_beta_9",
        branch_id="fork_a",
        branch_kind=BranchKind.COUNTERFACTUAL,
        node_id="issue_refund",
        agent_role="finops-executor",
        step_index=1,
        model_id="gemini-2.5-flash",
        messages=[{"content": "Refund order #42", "role": "user"}],
        memory_state={"meta": {"amount": 49.99, "currency": "USD"}, "order_id": "ord_42"},
        tool_call=ToolCallRecord(
            tool_name="stripe_refund",
            raw_args={"order_id": "ord_42", "amount": 49.99},
            normalized_args={"amount": 49.99, "order_id": "ord_42"},
        ),
        tool_result=ToolResultRecord(ok=True, status_code=200, payload={"refund_id": "re_1"}),
        telemetry=TelemetryMetrics(input_tokens=999, output_tokens=420, latency_ms=888.1),
        created_at=datetime(2026, 12, 17, 10, 0, tzinfo=UTC) + timedelta(hours=3),
    )

    assert len(snap_a.content_hash) == 64
    assert snap_a.content_hash == snap_b.content_hash
    assert verify_snapshot_integrity(snap_a) is True
    assert verify_snapshot_integrity(snap_b) is True


def test_content_hash_changes_on_any_semantic_mutation() -> None:
    base = build_snapshot(
        run_id="run_1",
        node_id="step_1",
        agent_role="planner",
        step_index=0,
        memory_state={"amount_cents": 4999},
    )
    mutated = build_snapshot(
        run_id="run_1",
        node_id="step_1",
        agent_role="planner",
        step_index=0,
        memory_state={"amount_cents": 5000},
    )
    assert base.content_hash != mutated.content_hash

    tampered = base.model_copy(update={"content_hash": "0" * 64})
    assert verify_snapshot_integrity(tampered) is False


def test_build_snapshot_isolates_caller_containers() -> None:
    working_memory: dict[str, object] = {"nested": {"flag": False}}
    working_messages: list[dict[str, object]] = [{"role": "user", "content": "initial"}]

    snap = build_snapshot(
        run_id="run_iso",
        node_id="n1",
        agent_role="agent",
        step_index=0,
        messages=working_messages,
        memory_state=working_memory,
    )

    # Mutate caller objects after snapshot creation.
    nested = working_memory["nested"]
    assert isinstance(nested, dict)
    nested["flag"] = True
    working_messages.append({"role": "assistant", "content": "mutated"})

    assert snap.memory_state == {"nested": {"flag": False}}
    assert len(snap.messages) == 1
    assert verify_snapshot_integrity(snap) is True


def test_clone_snapshot_state_copy_on_write_isolation_and_patching() -> None:
    source = build_snapshot(
        run_id="run_cow",
        snapshot_id="snap_origin",
        node_id="analyze",
        agent_role="analyst",
        step_index=2,
        model_id="gemini-2.5-flash",
        messages=[
            {"role": "system", "content": "Original system prompt"},
            {"role": "user", "content": "Investigate alert"},
        ],
        memory_state={
            "ticket": {"id": "INC-1", "severity": "sev2", "tags": ["db"]},
            "retry_count": 0,
        },
    )
    original_hash = source.content_hash

    cloned = clone_snapshot_state(
        source,
        memory_patch={"ticket": {"severity": "sev1"}, "patched": True},
        override_model_id="gemini-2.5-pro",
        override_system_instruction="Patched system prompt",
    )

    # Mutate cloned containers aggressively to prove zero aliasing.
    cloned.memory_state["ticket"]["tags"].append("fork-only")
    cloned.messages.append({"role": "assistant", "content": "fork reply"})

    assert cloned.source_snapshot_id == "snap_origin"
    assert cloned.source_step_index == 2
    assert cloned.model_id == "gemini-2.5-pro"
    assert cloned.memory_state["ticket"]["severity"] == "sev1"
    assert cloned.memory_state["ticket"]["id"] == "INC-1"
    assert cloned.memory_state["patched"] is True
    assert cloned.messages[0]["content"] == "Patched system prompt"

    # Source snapshot must remain completely untouched.
    assert source.model_id == "gemini-2.5-flash"
    assert source.memory_state == {
        "ticket": {"id": "INC-1", "severity": "sev2", "tags": ["db"]},
        "retry_count": 0,
    }
    assert len(source.messages) == 2
    assert source.messages[0]["content"] == "Original system prompt"
    assert source.content_hash == original_hash
    assert verify_snapshot_integrity(source) is True


def test_snapshot_to_execution_node_projection() -> None:
    snap = build_snapshot(
        run_id="run_proj",
        node_id="refund_tool",
        agent_role="executor",
        step_index=3,
        status=NodeStatus.HEALTHY,
    )
    node = snapshot_to_execution_node(snap, label="Refund Tool", branch_lane=1)
    assert node.snapshot_id == snap.snapshot_id
    assert node.content_hash == snap.content_hash
    assert node.label == "Refund Tool"
    assert node.branch_lane == 1
