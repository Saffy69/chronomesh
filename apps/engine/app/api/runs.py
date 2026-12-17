"""Execution run lifecycle, DAG hydration, and snapshot inspection endpoints."""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query, Request

from app.core.chaos import ChaosFaultProxy
from app.core.events import EventBus
from app.core.healer import SelfHealingCoordinator
from app.core.snapshot import snapshot_to_execution_node
from app.db.models import RunRecord
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.scenarios import get_scenario
from app.schemas.api import (
    CreateRunRequest,
    RunDetailResponse,
    RunSummary,
    SnapshotDetailResponse,
    SnapshotDiffEntry,
)
from app.schemas.common import RunStatus
from app.schemas.healing import ChaosFaultConfig
from app.schemas.snapshot import ExecutionNode, StateSnapshot

router = APIRouter(prefix="/api/v1/runs", tags=["runs"])


def _run_record_to_summary(record: RunRecord) -> RunSummary:
    chaos_config = ChaosFaultConfig.model_validate_json(record.chaos_config_json)
    return RunSummary(
        run_id=record.run_id,
        scenario_id=record.scenario_id,
        status=RunStatus(record.status),
        chaos_config=chaos_config,
        total_cost_usd=record.total_cost_usd,
        total_latency_ms=record.total_latency_ms,
        total_retries=record.total_retries,
        healed_count=record.healed_count,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def _project_execution_nodes(
    snapshots: list[StateSnapshot],
    node_labels: Mapping[str, str],
) -> list[ExecutionNode]:
    """Assign deterministic horizontal swimlanes: main=0, forks=1..N in discovery order."""
    lane_map: dict[str, int] = {"main": 0}
    next_lane = 1
    nodes: list[ExecutionNode] = []
    for snap in snapshots:
        if snap.branch_id not in lane_map:
            lane_map[snap.branch_id] = next_lane
            next_lane += 1
        nodes.append(
            snapshot_to_execution_node(
                snap,
                label=node_labels.get(snap.node_id, snap.node_id),
                branch_lane=lane_map[snap.branch_id],
            )
        )
    return nodes


def _compute_memory_diff(
    parent_memory: Mapping[str, Any],
    current_memory: Mapping[str, Any],
    prefix: str = "",
) -> list[SnapshotDiffEntry]:
    """Compute a deterministic key-level diff between parent and child memory dictionaries."""
    entries: list[SnapshotDiffEntry] = []
    all_keys = sorted(set(parent_memory.keys()) | set(current_memory.keys()))
    for key in all_keys:
        path = f"{prefix}.{key}" if prefix else key
        in_parent = key in parent_memory
        in_current = key in current_memory
        if not in_parent and in_current:
            entries.append(
                SnapshotDiffEntry(path=path, kind="added", before=None, after=current_memory[key])
            )
        elif in_parent and not in_current:
            entries.append(
                SnapshotDiffEntry(path=path, kind="removed", before=parent_memory[key], after=None)
            )
        else:
            before_val = parent_memory[key]
            after_val = current_memory[key]
            if isinstance(before_val, Mapping) and isinstance(after_val, Mapping):
                entries.extend(_compute_memory_diff(before_val, after_val, prefix=path))
            elif before_val != after_val:
                entries.append(
                    SnapshotDiffEntry(
                        path=path,
                        kind="changed",
                        before=before_val,
                        after=after_val,
                    )
                )
    return entries


async def _hydrate_run_detail(db: DatabaseManager, run_id: str) -> RunDetailResponse:
    async with db.session() as session:
        repo = ControlPlaneRepository(session)
        record = await repo.get_run(run_id)
        if record is None:
            raise HTTPException(status_code=404, detail=f"Run '{run_id}' not found")
        snapshots = await repo.list_run_snapshots(run_id)
        edges = await repo.list_run_edges(run_id)
        breaker_events = await repo.list_run_breaker_events(run_id)
        scorecards = await repo.list_run_scorecards(run_id)
        active_policies = await repo.list_policies(
            scenario_id=record.scenario_id,
            enabled_only=True,
        )

    node_labels: dict[str, str] = {}
    try:
        scenario_def = get_scenario(record.scenario_id)
        workflow = scenario_def.build_workflow(None)
        node_labels = {spec.node_id: spec.label for spec in workflow.nodes}
    except KeyError:
        pass

    return RunDetailResponse(
        run=_run_record_to_summary(record),
        nodes=_project_execution_nodes(snapshots, node_labels),
        snapshots=snapshots,
        edges=edges,
        breaker_events=breaker_events,
        scorecards=scorecards,
        active_policies=active_policies,
    )


@router.get("", response_model=list[RunSummary])
async def list_runs(
    request: Request,
    scenario_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[RunSummary]:
    """List recent ChronoMesh execution runs ordered newest-first."""
    db: DatabaseManager = request.app.state.db
    async with db.session() as session:
        records = await ControlPlaneRepository(session).list_runs(
            scenario_id=scenario_id,
            limit=limit,
        )
    return [_run_record_to_summary(record) for record in records]


@router.post("", response_model=RunDetailResponse)
async def create_run(
    body: CreateRunRequest,
    request: Request,
) -> RunDetailResponse:
    """Launch a scenario run with optional chaos injection and autonomous self-healing."""
    try:
        scenario_def = get_scenario(body.scenario_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    db: DatabaseManager = request.app.state.db
    event_bus: EventBus = request.app.state.event_bus
    coordinator: SelfHealingCoordinator = request.app.state.coordinator

    chaos_config = body.chaos_config
    if chaos_config is None:
        chaos_config = ChaosFaultConfig(enabled_faults=list(scenario_def.default_faults))

    chaos_proxy = ChaosFaultProxy(chaos_config) if chaos_config.enabled_faults else None
    workflow = scenario_def.build_workflow(chaos_proxy)
    breaker = scenario_def.build_breaker()
    oracle = scenario_def.build_oracle(event_bus)

    initial_memory = (
        dict(body.initial_memory)
        if body.initial_memory is not None
        else dict(scenario_def.default_initial_memory)
    )
    initial_messages = (
        list(body.initial_messages)
        if body.initial_messages is not None
        else [dict(msg) for msg in scenario_def.default_initial_messages]
    )

    run_id = f"run_{uuid4().hex[:12]}"

    if body.async_mode:
        # Pre-register background execution so SSE clients can connect immediately.
        async with db.session() as session:
            await ControlPlaneRepository(session).create_run(
                run_id=run_id,
                scenario_id=scenario_def.scenario_id,
                chaos_config=chaos_config,
                status=RunStatus.RUNNING,
            )

        async def _run_in_background() -> None:
            await coordinator.execute_run(
                workflow,
                initial_memory=initial_memory,
                initial_messages=initial_messages,
                chaos_config=chaos_config,
                breaker=breaker,
                oracle=oracle,
                run_id=run_id,
                load_active_policies=body.load_active_policies,
            )

        task = asyncio.create_task(_run_in_background())
        bg_tasks: set[asyncio.Task[Any]] = request.app.state.background_tasks
        bg_tasks.add(task)
        task.add_done_callback(bg_tasks.discard)
        return await _hydrate_run_detail(db, run_id)

    await coordinator.execute_run(
        workflow,
        initial_memory=initial_memory,
        initial_messages=initial_messages,
        chaos_config=chaos_config,
        breaker=breaker,
        oracle=oracle,
        run_id=run_id,
        load_active_policies=body.load_active_policies,
    )
    return await _hydrate_run_detail(db, run_id)


@router.get("/{run_id}", response_model=RunDetailResponse)
async def get_run_detail(run_id: str, request: Request) -> RunDetailResponse:
    """Return full hydrated DAG tree, snapshots, scorecards, and active policies for a run."""
    db: DatabaseManager = request.app.state.db
    return await _hydrate_run_detail(db, run_id)


@router.get("/{run_id}/snapshots/{snapshot_id}", response_model=SnapshotDetailResponse)
async def get_snapshot_detail(
    run_id: str,
    snapshot_id: str,
    request: Request,
) -> SnapshotDetailResponse:
    """Return full immutable snapshot payload plus structured memory diff against its parent."""
    db: DatabaseManager = request.app.state.db
    async with db.session() as session:
        repo = ControlPlaneRepository(session)
        snapshot = await repo.get_snapshot(snapshot_id)
        if snapshot is None or snapshot.run_id != run_id:
            raise HTTPException(
                status_code=404,
                detail=f"Snapshot '{snapshot_id}' not found in run '{run_id}'",
            )
        parent_memory: Mapping[str, Any] = {}
        if snapshot.parent_snapshot_id is not None:
            parent_snap = await repo.get_snapshot(snapshot.parent_snapshot_id)
            if parent_snap is not None:
                parent_memory = parent_snap.memory_state

    return SnapshotDetailResponse(
        snapshot=snapshot,
        parent_snapshot_id=snapshot.parent_snapshot_id,
        memory_diff=_compute_memory_diff(parent_memory, snapshot.memory_state),
    )
