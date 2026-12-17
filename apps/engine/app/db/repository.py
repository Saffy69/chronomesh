"""Typed async persistence repository enforcing ChronoMesh immutability invariants."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    BreakerEventRecord,
    EdgeRecord,
    GuardrailPolicyRecord,
    OracleScorecardRecord,
    RunRecord,
    SnapshotRecord,
)
from app.schemas import (
    BreakerEvent,
    ChaosFaultConfig,
    EdgeKind,
    ExecutionEdge,
    GuardrailPolicy,
    OracleScorecard,
    RunStatus,
    StateSnapshot,
)


class ImmutableSnapshotError(ValueError):
    """Raised if code attempts to overwrite an already-persisted snapshot."""


class ControlPlaneRepository:
    """Async repository for runs, append-only snapshots, DAG edges, scorecards, and policies."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create_run(
        self,
        run_id: str,
        scenario_id: str,
        chaos_config: ChaosFaultConfig | None = None,
        status: RunStatus = RunStatus.PENDING,
    ) -> RunRecord:
        """Create and persist a new agent execution run (or update a pre-registered one)."""
        config = chaos_config or ChaosFaultConfig()
        existing = await self.get_run(run_id)
        if existing is not None:
            existing.status = status.value
            existing.chaos_config_json = config.model_dump_json()
            await self.session.flush()
            return existing
        record = RunRecord(
            run_id=run_id,
            scenario_id=scenario_id,
            status=status.value,
            chaos_config_json=config.model_dump_json(),
        )
        self.session.add(record)
        await self.session.flush()
        return record

    async def get_run(self, run_id: str) -> RunRecord | None:
        """Fetch a run record by identifier."""
        return await self.session.get(RunRecord, run_id)

    async def list_runs(
        self,
        *,
        scenario_id: str | None = None,
        limit: int = 50,
    ) -> list[RunRecord]:
        """List recent runs ordered newest-first."""
        stmt = select(RunRecord).order_by(RunRecord.created_at.desc()).limit(limit)
        if scenario_id is not None:
            stmt = stmt.where(RunRecord.scenario_id == scenario_id)
        return list((await self.session.execute(stmt)).scalars().all())

    async def update_run_summary(
        self,
        run_id: str,
        *,
        status: RunStatus | None = None,
        total_cost_usd: float | None = None,
        total_latency_ms: float | None = None,
        total_retries: int | None = None,
        healed_count: int | None = None,
    ) -> RunRecord:
        """Update aggregate run status and telemetry counters."""
        record = await self.get_run(run_id)
        if record is None:
            raise KeyError(f"Run '{run_id}' not found")
        if status is not None:
            record.status = status.value
        if total_cost_usd is not None:
            record.total_cost_usd = total_cost_usd
        if total_latency_ms is not None:
            record.total_latency_ms = total_latency_ms
        if total_retries is not None:
            record.total_retries = total_retries
        if healed_count is not None:
            record.healed_count = healed_count
        await self.session.flush()
        return record

    async def save_snapshot(self, snapshot: StateSnapshot) -> StateSnapshot:
        """Persist an immutable snapshot; forbid overwriting existing snapshot IDs."""
        existing = await self.session.get(SnapshotRecord, snapshot.snapshot_id)
        if existing is not None:
            raise ImmutableSnapshotError(
                f"Snapshot '{snapshot.snapshot_id}' is immutable and already exists"
            )
        record = SnapshotRecord(
            snapshot_id=snapshot.snapshot_id,
            content_hash=snapshot.content_hash,
            run_id=snapshot.run_id,
            parent_snapshot_id=snapshot.parent_snapshot_id,
            branch_id=snapshot.branch_id,
            branch_kind=snapshot.branch_kind.value,
            step_index=snapshot.step_index,
            node_id=snapshot.node_id,
            status=snapshot.status.value,
            payload_json=snapshot.model_dump_json(),
            created_at=snapshot.created_at,
        )
        self.session.add(record)
        await self.session.flush()
        return snapshot

    async def get_snapshot(self, snapshot_id: str) -> StateSnapshot | None:
        """Load and validate an immutable snapshot from storage."""
        record = await self.session.get(SnapshotRecord, snapshot_id)
        if record is None:
            return None
        return StateSnapshot.model_validate_json(record.payload_json)

    async def list_run_snapshots(self, run_id: str) -> list[StateSnapshot]:
        """Return all snapshots for a run ordered chronologically."""
        stmt = (
            select(SnapshotRecord)
            .where(SnapshotRecord.run_id == run_id)
            .order_by(SnapshotRecord.step_index.asc(), SnapshotRecord.created_at.asc())
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return [StateSnapshot.model_validate_json(row.payload_json) for row in rows]

    async def get_ancestor_chain(self, snapshot_id: str) -> list[StateSnapshot]:
        """Walk parent pointers from `snapshot_id` back to the root, returned root-first."""
        chain: list[StateSnapshot] = []
        visited: set[str] = set()
        current_id: str | None = snapshot_id
        while current_id is not None and current_id not in visited:
            visited.add(current_id)
            snap = await self.get_snapshot(current_id)
            if snap is None:
                break
            chain.append(snap)
            current_id = snap.parent_snapshot_id
        chain.reverse()
        return chain

    async def save_edge(self, edge: ExecutionEdge) -> ExecutionEdge:
        """Persist a directed DAG edge between two snapshots."""
        record = EdgeRecord(
            edge_id=edge.edge_id,
            run_id=edge.run_id,
            source_snapshot_id=edge.source_snapshot_id,
            target_snapshot_id=edge.target_snapshot_id,
            edge_kind=edge.edge_kind.value,
            label=edge.label,
        )
        self.session.add(record)
        await self.session.flush()
        return edge

    async def list_run_edges(self, run_id: str) -> list[ExecutionEdge]:
        """Return all DAG edges for a run."""
        stmt = (
            select(EdgeRecord)
            .where(EdgeRecord.run_id == run_id)
            .order_by(EdgeRecord.created_at.asc())
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return [
            ExecutionEdge(
                edge_id=row.edge_id,
                run_id=row.run_id,
                source_snapshot_id=row.source_snapshot_id,
                target_snapshot_id=row.target_snapshot_id,
                edge_kind=EdgeKind(row.edge_kind),
                label=row.label,
            )
            for row in rows
        ]

    async def save_breaker_event(self, event: BreakerEvent) -> BreakerEvent:
        """Persist a circuit-breaker halt event."""
        record = BreakerEventRecord(
            breaker_id=event.breaker_id,
            run_id=event.run_id,
            snapshot_id=event.snapshot_id,
            reason=event.reason.value,
            payload_json=event.model_dump_json(),
            tripped_at=event.tripped_at,
        )
        self.session.add(record)
        await self.session.flush()
        return event

    async def list_run_breaker_events(self, run_id: str) -> list[BreakerEvent]:
        """Return all circuit-breaker events recorded during a run."""
        stmt = (
            select(BreakerEventRecord)
            .where(BreakerEventRecord.run_id == run_id)
            .order_by(BreakerEventRecord.tripped_at.asc())
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return [BreakerEvent.model_validate_json(row.payload_json) for row in rows]

    async def save_oracle_scorecard(
        self, run_id: str, scorecard: OracleScorecard
    ) -> OracleScorecard:
        """Persist a deterministic Oracle evaluation scorecard."""
        record = OracleScorecardRecord(
            run_id=run_id,
            branch_id=scorecard.branch_id,
            snapshot_id=scorecard.snapshot_id,
            outcome=scorecard.outcome.value,
            pareto_score=scorecard.pareto_score,
            payload_json=scorecard.model_dump_json(),
        )
        self.session.add(record)
        await self.session.flush()
        return scorecard

    async def list_run_scorecards(self, run_id: str) -> list[OracleScorecard]:
        """Return all Oracle scorecards for a run."""
        stmt = (
            select(OracleScorecardRecord)
            .where(OracleScorecardRecord.run_id == run_id)
            .order_by(OracleScorecardRecord.pareto_score.desc())
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return [OracleScorecard.model_validate_json(row.payload_json) for row in rows]

    async def upsert_policy(self, policy: GuardrailPolicy) -> GuardrailPolicy:
        """Insert or update a versioned guardrail policy."""
        existing = await self.session.get(GuardrailPolicyRecord, policy.policy_id)
        if existing is None:
            record = GuardrailPolicyRecord(
                policy_id=policy.policy_id,
                version=policy.version,
                scenario_id=policy.scenario_id,
                target_node_id=policy.target_node_id,
                policy_type=policy.policy_type.value,
                name=policy.name,
                enabled=policy.enabled,
                payload_json=policy.model_dump_json(),
                created_at=policy.created_at,
            )
            self.session.add(record)
        else:
            existing.version = policy.version
            existing.enabled = policy.enabled
            existing.name = policy.name
            existing.payload_json = policy.model_dump_json()
        await self.session.flush()
        return policy

    async def list_policies(
        self,
        *,
        scenario_id: str | None = None,
        enabled_only: bool = False,
    ) -> list[GuardrailPolicy]:
        """List synthesized guardrail policies with optional filters."""
        stmt = select(GuardrailPolicyRecord).order_by(GuardrailPolicyRecord.created_at.desc())
        if scenario_id is not None:
            stmt = stmt.where(GuardrailPolicyRecord.scenario_id == scenario_id)
        if enabled_only:
            stmt = stmt.where(GuardrailPolicyRecord.enabled.is_(True))
        rows = (await self.session.execute(stmt)).scalars().all()
        return [GuardrailPolicy.model_validate_json(row.payload_json) for row in rows]

    async def set_policy_enabled(self, policy_id: str, enabled: bool) -> GuardrailPolicy:
        """Toggle a guardrail policy on or off at runtime."""
        record = await self.session.get(GuardrailPolicyRecord, policy_id)
        if record is None:
            raise KeyError(f"Policy '{policy_id}' not found")
        parsed = GuardrailPolicy.model_validate_json(record.payload_json)
        updated = parsed.model_copy(update={"enabled": enabled})
        record.enabled = enabled
        record.payload_json = updated.model_dump_json()
        await self.session.flush()
        return updated
