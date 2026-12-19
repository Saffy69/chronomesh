"""Parallel asyncio Counterfactual Fork Runner with copy-on-write branch isolation."""

from __future__ import annotations

import asyncio
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from app.core.breaker import CircuitBreaker
from app.core.dag_runner import DAGRunner, DAGRunResult, WorkflowProtocol
from app.core.events import EventBus, make_runner_event_hooks
from app.core.llm import MultiModelRouter
from app.core.strategies import RecoveryStrategy, StrategyPatch, default_recovery_strategies
from app.core.triage import RewindPlan
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import BranchKind, EdgeKind, RunStatus, StreamEventType
from app.schemas.healing import (
    BreakerEvent,
    ChaosFaultConfig,
    CounterfactualBranch,
    GuardrailPolicy,
)
from app.schemas.snapshot import ExecutionEdge, StateMutationRequest, StateSnapshot


@dataclass(frozen=True, slots=True)
class ForkBranchResult:
    """Complete execution outcome for a single counterfactual strategy branch."""

    branch: CounterfactualBranch
    patch: StrategyPatch
    run_result: DAGRunResult | None = None
    error: str | None = None

    @property
    def succeeded(self) -> bool:
        return (
            self.error is None
            and self.run_result is not None
            and self.run_result.status == RunStatus.COMPLETED
        )


@dataclass(frozen=True, slots=True)
class ForkBatchResult:
    """Aggregated result of rewinding and spawning all parallel counterfactual forks."""

    rewind_plan: RewindPlan
    rewind_edge: ExecutionEdge | None
    branches: list[ForkBranchResult] = field(default_factory=list)


class _ScopedRepository:
    """Per-operation session wrapper that serializes commits cleanly under SQLite WAL."""

    def __init__(self, db: DatabaseManager, write_lock: asyncio.Lock) -> None:
        self._db = db
        self._write_lock = write_lock

    async def create_run(
        self,
        run_id: str,
        scenario_id: str,
        chaos_config: ChaosFaultConfig | None = None,
        status: RunStatus = RunStatus.PENDING,
    ) -> Any:
        async with self._write_lock, self._db.session() as session:
            return await ControlPlaneRepository(session).create_run(
                run_id=run_id,
                scenario_id=scenario_id,
                chaos_config=chaos_config,
                status=status,
            )

    async def update_run_summary(
        self,
        run_id: str,
        *,
        status: RunStatus | None = None,
        total_cost_usd: float | None = None,
        total_latency_ms: float | None = None,
        total_retries: int | None = None,
        healed_count: int | None = None,
    ) -> Any:
        async with self._write_lock, self._db.session() as session:
            return await ControlPlaneRepository(session).update_run_summary(
                run_id,
                status=status,
                total_cost_usd=total_cost_usd,
                total_latency_ms=total_latency_ms,
                total_retries=total_retries,
                healed_count=healed_count,
            )

    async def save_snapshot(self, snapshot: StateSnapshot) -> StateSnapshot:
        async with self._write_lock, self._db.session() as session:
            return await ControlPlaneRepository(session).save_snapshot(snapshot)

    async def get_snapshot(self, snapshot_id: str) -> StateSnapshot | None:
        async with self._db.session() as session:
            return await ControlPlaneRepository(session).get_snapshot(snapshot_id)

    async def save_edge(self, edge: ExecutionEdge) -> ExecutionEdge:
        async with self._write_lock, self._db.session() as session:
            return await ControlPlaneRepository(session).save_edge(edge)

    async def save_breaker_event(self, event: BreakerEvent) -> BreakerEvent:
        async with self._write_lock, self._db.session() as session:
            return await ControlPlaneRepository(session).save_breaker_event(event)


def _slug_strategy(name: str) -> str:
    return "".join(ch.lower() for ch in name if ch.isalnum())[:14] or "strategy"


class CounterfactualForkRunner:
    """Rewinds a tripped run to S_{t-k} and executes candidate recovery forks in parallel."""

    def __init__(
        self,
        db: DatabaseManager,
        *,
        event_bus: EventBus | None = None,
        strategies: Mapping[str, RecoveryStrategy] | None = None,
        primary_model: str = "gemini-2.5-flash",
        fallback_model: str = "gpt-4o-mini",
        llm_router: MultiModelRouter | None = None,
    ) -> None:
        self._db = db
        self._event_bus = event_bus
        self._llm_router = llm_router
        self._strategies: dict[str, RecoveryStrategy] = (
            dict(strategies)
            if strategies is not None
            else default_recovery_strategies(
                primary_model=primary_model,
                fallback_model=fallback_model,
            )
        )
        self._write_lock = asyncio.Lock()

    async def run_forks(
        self,
        workflow: WorkflowProtocol,
        rewind_plan: RewindPlan,
        *,
        base_policies: Sequence[GuardrailPolicy] = (),
        breaker: CircuitBreaker | None = None,
        max_branches: int = 3,
        max_steps: int = 32,
    ) -> ForkBatchResult:
        """Spawn parallel isolated counterfactual branches from `rewind_plan.rewind_snapshot_id`."""
        scoped_repo = _ScopedRepository(self._db, self._write_lock)
        rewind_snapshot = await scoped_repo.get_snapshot(rewind_plan.rewind_snapshot_id)
        if rewind_snapshot is None:
            raise KeyError(f"Rewind snapshot '{rewind_plan.rewind_snapshot_id}' not found")

        rewind_edge: ExecutionEdge | None = None
        if rewind_plan.rewind_snapshot_id != rewind_plan.tripped_snapshot_id:
            rewind_edge = ExecutionEdge(
                edge_id=f"edge_{uuid4().hex[:12]}",
                run_id=rewind_plan.run_id,
                source_snapshot_id=rewind_plan.tripped_snapshot_id,
                target_snapshot_id=rewind_plan.rewind_snapshot_id,
                edge_kind=EdgeKind.REWIND,
                label=f"rewind k={rewind_plan.rewind_depth}",
            )
            await scoped_repo.save_edge(rewind_edge)

        if self._event_bus is not None:
            self._event_bus.emit(
                run_id=rewind_plan.run_id,
                event_type=StreamEventType.REWIND_SELECTED,
                branch_id="main",
                snapshot_id=rewind_plan.rewind_snapshot_id,
                payload={
                    "tripped_snapshot_id": rewind_plan.tripped_snapshot_id,
                    "rewind_snapshot_id": rewind_plan.rewind_snapshot_id,
                    "rewind_depth": rewind_plan.rewind_depth,
                    "resume_node_id": rewind_plan.resume_node_id,
                    "root_cause_summary": rewind_plan.root_cause_summary,
                },
            )

        selected: list[RecoveryStrategy] = []
        for candidate in rewind_plan.ranked_strategies:
            strategy = self._strategies.get(candidate.strategy_name)
            if strategy is not None:
                selected.append(strategy)
            if len(selected) >= max_branches:
                break

        if not selected:
            raise ValueError("No registered recovery strategies matched the rewind plan")

        tasks = [
            self._run_single_branch(
                index=idx,
                strategy=strategy,
                workflow=workflow,
                rewind_plan=rewind_plan,
                rewind_snapshot=rewind_snapshot,
                scoped_repo=scoped_repo,
                base_policies=base_policies,
                breaker=breaker,
                max_steps=max_steps,
            )
            for idx, strategy in enumerate(selected)
        ]
        # return_exceptions=True guarantees a crashing branch never cancels sibling branches.
        raw_results = await asyncio.gather(*tasks, return_exceptions=True)

        branches: list[ForkBranchResult] = []
        for idx, item in enumerate(raw_results):
            if isinstance(item, BaseException):
                strategy = selected[idx]
                fallback_patch = StrategyPatch(
                    strategy_name=strategy.name,
                    hypothesis=f"Fork execution failed before completion: {item}",
                )
                branches.append(
                    ForkBranchResult(
                        branch=CounterfactualBranch(
                            branch_id=f"fork_{idx + 1}_{_slug_strategy(strategy.name)}_err",
                            run_id=rewind_plan.run_id,
                            parent_snapshot_id=rewind_plan.rewind_snapshot_id,
                            strategy_name=strategy.name,
                            hypothesis=fallback_patch.hypothesis,
                        ),
                        patch=fallback_patch,
                        run_result=None,
                        error=f"{type(item).__name__}: {item}",
                    )
                )
            else:
                branches.append(item)

        return ForkBatchResult(
            rewind_plan=rewind_plan,
            rewind_edge=rewind_edge,
            branches=branches,
        )

    async def _run_single_branch(
        self,
        *,
        index: int,
        strategy: RecoveryStrategy,
        workflow: WorkflowProtocol,
        rewind_plan: RewindPlan,
        rewind_snapshot: StateSnapshot,
        scoped_repo: _ScopedRepository,
        base_policies: Sequence[GuardrailPolicy],
        breaker: CircuitBreaker | None,
        max_steps: int,
    ) -> ForkBranchResult:
        patch = strategy.build_patch(
            rewind_plan=rewind_plan,
            source_snapshot=rewind_snapshot,
            scenario_id=workflow.scenario_id,
        )
        branch_id = f"fork_{index + 1}_{_slug_strategy(strategy.name)}_{uuid4().hex[:6]}"
        branch_policies = list(base_policies)
        if patch.candidate_policy is not None:
            branch_policies.append(patch.candidate_policy)

        if self._event_bus is not None:
            self._event_bus.emit(
                run_id=rewind_plan.run_id,
                event_type=StreamEventType.FORK_SPAWNED,
                branch_id=branch_id,
                snapshot_id=rewind_plan.rewind_snapshot_id,
                payload={
                    "branch_id": branch_id,
                    "strategy_name": strategy.name,
                    "hypothesis": patch.hypothesis,
                    "parent_snapshot_id": rewind_plan.rewind_snapshot_id,
                    "candidate_policy_id": (
                        patch.candidate_policy.policy_id
                        if patch.candidate_policy is not None
                        else None
                    ),
                },
            )

        on_node_started = None
        on_checkpoint = None
        on_breaker_tripped = None
        if self._event_bus is not None:
            on_node_started, on_checkpoint, on_breaker_tripped = make_runner_event_hooks(
                self._event_bus
            )

        runner = DAGRunner(
            scoped_repo,
            breaker=breaker,
            on_node_started=on_node_started,
            on_checkpoint=on_checkpoint,
            on_breaker_tripped=on_breaker_tripped,
            llm_router=self._llm_router,
        )

        mutation = StateMutationRequest(
            source_snapshot_id=rewind_plan.rewind_snapshot_id,
            branch_label=branch_id,
            memory_patch=patch.memory_patch,
            override_model_id=patch.override_model_id,
            override_system_instruction=patch.override_system_instruction,
        )

        try:
            run_result = await runner.fork_from_snapshot(
                workflow,
                source_snapshot_id=rewind_plan.rewind_snapshot_id,
                mutation=mutation,
                branch_id=branch_id,
                branch_kind=BranchKind.COUNTERFACTUAL,
                edge_kind=EdgeKind.COUNTERFACTUAL_FORK,
                edge_label=strategy.name,
                start_node_id=rewind_plan.resume_node_id,
                replay_source_node=rewind_plan.replay_source_node,
                messages_override=patch.compacted_messages,
                active_policies=branch_policies,
                breaker=breaker,
                max_steps=max_steps,
            )
            final_snap = run_result.final_snapshot
            branch = CounterfactualBranch(
                branch_id=branch_id,
                run_id=rewind_plan.run_id,
                parent_snapshot_id=rewind_plan.rewind_snapshot_id,
                strategy_name=strategy.name,
                hypothesis=patch.hypothesis,
                resulting_snapshot_id=final_snap.snapshot_id if final_snap is not None else None,
            )
            return ForkBranchResult(branch=branch, patch=patch, run_result=run_result)
        except Exception as exc:
            branch = CounterfactualBranch(
                branch_id=branch_id,
                run_id=rewind_plan.run_id,
                parent_snapshot_id=rewind_plan.rewind_snapshot_id,
                strategy_name=strategy.name,
                hypothesis=patch.hypothesis,
            )
            return ForkBranchResult(
                branch=branch,
                patch=patch,
                run_result=None,
                error=f"{type(exc).__name__}: {exc}",
            )
