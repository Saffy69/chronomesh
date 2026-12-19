"""End-to-end Self-Healing Coordinator chaining triage, forks, oracle, and policy synthesis."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any
from uuid import uuid4

from app.core.breaker import CircuitBreaker
from app.core.dag_runner import DAGRunner, DAGRunResult, WorkflowProtocol
from app.core.events import EventBus, make_runner_event_hooks
from app.core.forker import CounterfactualForkRunner, ForkBatchResult
from app.core.llm import MultiModelRouter
from app.core.oracle import DeterministicOracle, OracleVerdict
from app.core.regression import RegressionFixtureExporter
from app.core.synthesizer import PolicyRegistry, PolicySynthesizer, SynthesizedPolicyResult
from app.core.triage import RewindPlan, RootCauseTriage
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import RunStatus, StreamEventType
from app.schemas.healing import ChaosFaultConfig, GuardrailPolicy


@dataclass(frozen=True, slots=True)
class HealingRunResult:
    """Complete outcome of executing a workflow under the ChronoMesh control plane."""

    run_id: str
    scenario_id: str
    status: RunStatus
    main_result: DAGRunResult
    healed: bool = False
    escalated: bool = False
    rewind_plan: RewindPlan | None = None
    fork_batch: ForkBatchResult | None = None
    verdict: OracleVerdict | None = None
    synthesized_policy: SynthesizedPolicyResult | None = None
    regression_pytest_code: str | None = None


class SelfHealingCoordinator:
    """Runs a workflow with deterministic breakers and autonomous counterfactual recovery."""

    def __init__(
        self,
        db: DatabaseManager,
        *,
        event_bus: EventBus | None = None,
        triage: RootCauseTriage | None = None,
        fork_runner: CounterfactualForkRunner | None = None,
        policy_registry: PolicyRegistry | None = None,
        regression_exporter: RegressionFixtureExporter | None = None,
        llm_router: MultiModelRouter | None = None,
    ) -> None:
        self._db = db
        self._event_bus = event_bus
        self._llm_router = llm_router
        self._triage = triage or RootCauseTriage()
        self._fork_runner = fork_runner or CounterfactualForkRunner(
            db,
            event_bus=event_bus,
            llm_router=llm_router,
        )
        self._registry = policy_registry or PolicyRegistry(db, event_bus=event_bus)
        self._synthesizer = PolicySynthesizer(self._registry)
        self._exporter = regression_exporter or RegressionFixtureExporter()

    @property
    def policy_registry(self) -> PolicyRegistry:
        return self._registry

    async def execute_run(
        self,
        workflow: WorkflowProtocol,
        *,
        initial_memory: Mapping[str, Any] | None = None,
        initial_messages: Sequence[dict[str, Any]] | None = None,
        chaos_config: ChaosFaultConfig | None = None,
        breaker: CircuitBreaker | None = None,
        oracle: DeterministicOracle | None = None,
        run_id: str | None = None,
        load_active_policies: bool = True,
        extra_policies: Sequence[GuardrailPolicy] = (),
        max_fork_branches: int = 3,
        max_steps: int = 32,
    ) -> HealingRunResult:
        """Execute `workflow`, autonomously healing via parallel forks if a breaker trips."""
        resolved_run_id = run_id or f"run_{uuid4().hex[:12]}"
        active_policies: list[GuardrailPolicy] = []
        if load_active_policies:
            active_policies.extend(
                await self._registry.list_policies(
                    scenario_id=workflow.scenario_id,
                    enabled_only=True,
                )
            )
        active_policies.extend(extra_policies)

        if self._event_bus is not None:
            self._event_bus.emit(
                run_id=resolved_run_id,
                event_type=StreamEventType.RUN_STARTED,
                branch_id="main",
                payload={
                    "scenario_id": workflow.scenario_id,
                    "active_policy_ids": [p.policy_id for p in active_policies],
                    "enabled_faults": (
                        [f.value for f in chaos_config.enabled_faults]
                        if chaos_config is not None
                        else []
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

        async with self._db.session() as session:
            repo = ControlPlaneRepository(session)
            runner = DAGRunner(
                repo,
                breaker=breaker,
                on_node_started=on_node_started,
                on_checkpoint=on_checkpoint,
                on_breaker_tripped=on_breaker_tripped,
                llm_router=self._llm_router,
            )
            main_result = await runner.run_workflow(
                workflow,
                initial_memory=initial_memory,
                initial_messages=(
                    list(initial_messages) if initial_messages is not None else None
                ),
                chaos_config=chaos_config,
                active_policies=active_policies,
                run_id=resolved_run_id,
                max_steps=max_steps,
            )

        if not main_result.breaker_events:
            if self._event_bus is not None:
                self._event_bus.emit(
                    run_id=resolved_run_id,
                    event_type=StreamEventType.RUN_COMPLETED,
                    branch_id="main",
                    snapshot_id=(
                        main_result.final_snapshot.snapshot_id
                        if main_result.final_snapshot is not None
                        else None
                    ),
                    payload={
                        "healed": False,
                        "total_cost_usd": main_result.total_telemetry.cost_usd,
                        "total_latency_ms": main_result.total_telemetry.latency_ms,
                        "total_retries": main_result.total_telemetry.retries,
                    },
                )
            return HealingRunResult(
                run_id=resolved_run_id,
                scenario_id=workflow.scenario_id,
                status=main_result.status,
                main_result=main_result,
            )

        # Breaker tripped: enter autonomous rewind -> parallel fork -> oracle -> policy synthesis.
        async with self._db.session() as session:
            await ControlPlaneRepository(session).update_run_summary(
                resolved_run_id,
                status=RunStatus.HEALING,
            )

        tripped_event = main_result.breaker_events[-1]
        rewind_plan = self._triage.analyze(
            tripped_event,
            main_result.snapshots,
        )

        fork_batch = await self._fork_runner.run_forks(
            workflow,
            rewind_plan,
            base_policies=active_policies,
            breaker=breaker,
            max_branches=max_fork_branches,
            max_steps=max_steps,
        )

        active_oracle = oracle or DeterministicOracle(event_bus=self._event_bus)
        verdict = await active_oracle.evaluate_batch(fork_batch, db=self._db)

        if verdict.winner is None:
            async with self._db.session() as session:
                await ControlPlaneRepository(session).update_run_summary(
                    resolved_run_id,
                    status=RunStatus.ESCALATED,
                )
            if self._event_bus is not None:
                self._event_bus.emit(
                    run_id=resolved_run_id,
                    event_type=StreamEventType.RUN_ESCALATED,
                    branch_id="main",
                    snapshot_id=tripped_event.snapshot_id,
                    payload={
                        "reason": tripped_event.reason.value,
                        "diagnostic_summary": tripped_event.diagnostic_summary,
                        "attempted_branches": len(fork_batch.branches),
                    },
                )
            return HealingRunResult(
                run_id=resolved_run_id,
                scenario_id=workflow.scenario_id,
                status=RunStatus.ESCALATED,
                main_result=main_result,
                healed=False,
                escalated=True,
                rewind_plan=rewind_plan,
                fork_batch=fork_batch,
                verdict=verdict,
            )

        fixture = self._exporter.build_fixture(
            scenario_id=workflow.scenario_id,
            rewind_plan=rewind_plan,
            verdict=verdict,
        )
        synthesized = await self._synthesizer.synthesize_from_verdict(
            scenario_id=workflow.scenario_id,
            rewind_plan=rewind_plan,
            verdict=verdict,
            regression_fixture=fixture,
        )
        pytest_code = (
            self._exporter.to_pytest_code(synthesized.policy) if synthesized is not None else None
        )

        winner_telemetry = (
            verdict.winner.run_result.total_telemetry
            if verdict.winner.run_result is not None
            else main_result.total_telemetry
        )
        total_cost = round(main_result.total_telemetry.cost_usd + winner_telemetry.cost_usd, 6)
        total_latency = round(
            main_result.total_telemetry.latency_ms + winner_telemetry.latency_ms,
            3,
        )
        total_retries = (
            main_result.total_telemetry.retries
            + winner_telemetry.retries
            + len(fork_batch.branches)
        )

        async with self._db.session() as session:
            await ControlPlaneRepository(session).update_run_summary(
                resolved_run_id,
                status=RunStatus.COMPLETED,
                total_cost_usd=total_cost,
                total_latency_ms=total_latency,
                total_retries=total_retries,
                healed_count=1,
            )

        if self._event_bus is not None:
            self._event_bus.emit(
                run_id=resolved_run_id,
                event_type=StreamEventType.RUN_COMPLETED,
                branch_id=verdict.winner.branch.branch_id,
                snapshot_id=verdict.winner.branch.resulting_snapshot_id,
                payload={
                    "healed": True,
                    "winner_branch_id": verdict.winner.branch.branch_id,
                    "winner_strategy": verdict.winner.branch.strategy_name,
                    "policy_id": (
                        synthesized.policy.policy_id if synthesized is not None else None
                    ),
                    "total_cost_usd": total_cost,
                    "total_latency_ms": total_latency,
                    "total_retries": total_retries,
                },
            )

        return HealingRunResult(
            run_id=resolved_run_id,
            scenario_id=workflow.scenario_id,
            status=RunStatus.COMPLETED,
            main_result=main_result,
            healed=True,
            escalated=False,
            rewind_plan=rewind_plan,
            fork_batch=fork_batch,
            verdict=verdict,
            synthesized_policy=synthesized,
            regression_pytest_code=pytest_code,
        )
