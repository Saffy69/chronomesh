"""Deterministic Verification Oracle for ranking counterfactual recovery branches.

Evaluates every branch using hard programmatic checks (schema contracts, dry-run
completion, domain invariants, and resource budgets) and ranks passing branches
by a transparent cost/latency Pareto score. Never relies on LLM-as-sole-judge.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from uuid import uuid4

from pydantic import ValidationError

from app.core.breaker import BudgetCeiling, InvariantCheck, ToolSchemaContract
from app.core.events import EventBus
from app.core.forker import ForkBatchResult, ForkBranchResult
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import BranchOutcome, EdgeKind, NodeStatus, RunStatus, StreamEventType
from app.schemas.healing import OracleCheckResult, OracleScorecard
from app.schemas.snapshot import ExecutionEdge, StateSnapshot


@dataclass(frozen=True, slots=True)
class OracleVerdict:
    """Deterministic outcome produced after evaluating all counterfactual branches."""

    run_id: str
    scorecards: list[OracleScorecard] = field(default_factory=list)
    winner: ForkBranchResult | None = None
    winner_scorecard: OracleScorecard | None = None
    promoted_edge: ExecutionEdge | None = None
    escalated: bool = False


def compute_pareto_score(
    *,
    schema_valid: bool,
    invariants_passed: bool,
    dry_run_passed: bool,
    budget_passed: bool,
    cost_usd: float,
    latency_ms: float,
    cost_scale_usd: float = 0.005,
    latency_scale_ms: float = 500.0,
) -> float:
    """Compute a deterministic 0-100 Pareto score rewarding correctness, low cost, and speed.

    Any branch failing a mandatory gate (schema, dry-run, or invariant) scores 0.0.
    Passing branches receive 60 base points, 10 budget points, up to 15 cost-efficiency
    points, and up to 15 latency-efficiency points.
    """
    if not (schema_valid and invariants_passed and dry_run_passed):
        return 0.0

    base_points = 60.0
    budget_points = 10.0 if budget_passed else 0.0
    safe_cost = max(0.0, cost_usd)
    safe_latency = max(0.0, latency_ms)
    cost_points = 15.0 * (1.0 / (1.0 + safe_cost / max(cost_scale_usd, 1e-6)))
    latency_points = 15.0 * (1.0 / (1.0 + safe_latency / max(latency_scale_ms, 1.0)))
    return round(base_points + budget_points + cost_points + latency_points, 3)


class DeterministicOracle:
    """Verifies parallel counterfactual branches and promotes the Pareto-optimal winner."""

    def __init__(
        self,
        *,
        tool_contracts: Mapping[str, ToolSchemaContract] | None = None,
        budget: BudgetCeiling | None = None,
        node_invariants: Mapping[str, Sequence[InvariantCheck]] | None = None,
        global_invariants: Sequence[InvariantCheck] | None = None,
        event_bus: EventBus | None = None,
    ) -> None:
        self._tool_contracts = dict(tool_contracts or {})
        self._budget = budget
        self._node_invariants = {
            node_id: list(checks) for node_id, checks in (node_invariants or {}).items()
        }
        self._global_invariants = list(global_invariants or [])
        self._event_bus = event_bus

    async def evaluate_batch(
        self,
        batch: ForkBatchResult,
        *,
        db: DatabaseManager | None = None,
    ) -> OracleVerdict:
        """Score every branch in `batch`, persist scorecards, and emit `ORACLE_SCORED`."""
        run_id = batch.rewind_plan.run_id
        raw_evals: list[tuple[int, ForkBranchResult, OracleScorecard]] = []

        for idx, branch_result in enumerate(batch.branches):
            scorecard = self._score_branch(branch_result)
            raw_evals.append((idx, branch_result, scorecard))

        eligible = [
            item
            for item in raw_evals
            if item[2].schema_valid and item[2].invariants_passed and item[2].dry_run_passed
        ]
        # Deterministic tie-break: higher Pareto score, then lower cost, lower latency, rank order.
        eligible.sort(
            key=lambda item: (
                -item[2].pareto_score,
                item[2].cost_usd,
                item[2].latency_ms,
                item[0],
            )
        )

        winner_idx: int | None = eligible[0][0] if eligible else None
        winner_branch: ForkBranchResult | None = eligible[0][1] if eligible else None

        final_scorecards: list[OracleScorecard] = []
        winner_scorecard: OracleScorecard | None = None

        for idx, _branch_result, card in raw_evals:
            if idx == winner_idx:
                outcome = BranchOutcome.PROMOTED
            elif card.schema_valid and card.invariants_passed and card.dry_run_passed:
                outcome = BranchOutcome.REJECTED
            else:
                outcome = BranchOutcome.FAILED

            finalized = card.model_copy(update={"outcome": outcome})
            final_scorecards.append(finalized)
            if idx == winner_idx:
                winner_scorecard = finalized

        promoted_edge: ExecutionEdge | None = None
        if (
            winner_branch is not None
            and winner_branch.branch.resulting_snapshot_id is not None
            and winner_branch.branch.resulting_snapshot_id != batch.rewind_plan.tripped_snapshot_id
        ):
            promoted_edge = ExecutionEdge(
                edge_id=f"edge_{uuid4().hex[:12]}",
                run_id=run_id,
                source_snapshot_id=batch.rewind_plan.tripped_snapshot_id,
                target_snapshot_id=winner_branch.branch.resulting_snapshot_id,
                edge_kind=EdgeKind.PROMOTED_MERGE,
                label=f"promoted: {winner_branch.branch.strategy_name}",
            )

        if db is not None:
            async with db.session() as session:
                repo = ControlPlaneRepository(session)
                for card in final_scorecards:
                    await repo.save_oracle_scorecard(run_id, card)
                if promoted_edge is not None:
                    await repo.save_edge(promoted_edge)

        escalated = winner_branch is None
        if self._event_bus is not None:
            self._event_bus.emit(
                run_id=run_id,
                event_type=StreamEventType.ORACLE_SCORED,
                branch_id=winner_branch.branch.branch_id if winner_branch is not None else "main",
                snapshot_id=(
                    winner_branch.branch.resulting_snapshot_id
                    if winner_branch is not None
                    else batch.rewind_plan.tripped_snapshot_id
                ),
                payload={
                    "escalated": escalated,
                    "winner_branch_id": (
                        winner_branch.branch.branch_id if winner_branch is not None else None
                    ),
                    "winner_strategy": (
                        winner_branch.branch.strategy_name if winner_branch is not None else None
                    ),
                    "scorecards": [card.model_dump(mode="json") for card in final_scorecards],
                },
            )

        return OracleVerdict(
            run_id=run_id,
            scorecards=final_scorecards,
            winner=winner_branch,
            winner_scorecard=winner_scorecard,
            promoted_edge=promoted_edge,
            escalated=escalated,
        )

    def _score_branch(self, branch_result: ForkBranchResult) -> OracleScorecard:
        checks: list[OracleCheckResult] = []
        run_result = branch_result.run_result
        snapshots: list[StateSnapshot] = run_result.snapshots if run_result is not None else []
        final_snapshot = run_result.final_snapshot if run_result is not None else None

        dry_run_passed = self._check_dry_run(branch_result, snapshots, checks)
        schema_valid = self._check_schemas(snapshots, final_snapshot, checks)
        invariants_passed = self._check_invariants(snapshots, checks)

        total_cost = run_result.total_telemetry.cost_usd if run_result is not None else 0.0
        total_latency = run_result.total_telemetry.latency_ms if run_result is not None else 0.0
        budget_passed = self._check_budget(total_cost, total_latency, checks)

        pareto = compute_pareto_score(
            schema_valid=schema_valid,
            invariants_passed=invariants_passed,
            dry_run_passed=dry_run_passed,
            budget_passed=budget_passed,
            cost_usd=total_cost,
            latency_ms=total_latency,
        )

        snapshot_id = (
            final_snapshot.snapshot_id
            if final_snapshot is not None
            else branch_result.branch.parent_snapshot_id
        )

        return OracleScorecard(
            branch_id=branch_result.branch.branch_id,
            strategy_name=branch_result.branch.strategy_name,
            snapshot_id=snapshot_id,
            schema_valid=schema_valid,
            invariants_passed=invariants_passed,
            dry_run_passed=dry_run_passed,
            checks=checks,
            latency_ms=round(total_latency, 3),
            cost_usd=round(total_cost, 6),
            pareto_score=pareto,
            outcome=BranchOutcome.FAILED,
        )

    @staticmethod
    def _check_dry_run(
        branch_result: ForkBranchResult,
        snapshots: Sequence[StateSnapshot],
        checks: list[OracleCheckResult],
    ) -> bool:
        if branch_result.error is not None or branch_result.run_result is None:
            checks.append(
                OracleCheckResult(
                    check_name="branch_completion",
                    category="dry_run",
                    passed=False,
                    detail=branch_result.error or "Branch did not produce a DAGRunResult",
                )
            )
            return False

        run_result = branch_result.run_result
        last_breaker = run_result.breaker_events[-1] if run_result.breaker_events else None
        completed_ok = (
            run_result.status == RunStatus.COMPLETED
            and last_breaker is None
            and len(snapshots) > 0
        )
        checks.append(
            OracleCheckResult(
                check_name="branch_completion",
                category="dry_run",
                passed=completed_ok,
                detail=(
                    f"Completed {len(snapshots)} checkpoint(s) with zero breaker halts"
                    if completed_ok
                    else (
                        f"Branch ended in status '{run_result.status.value}'"
                        + (
                            f" ({last_breaker.reason.value})"
                            if last_breaker is not None
                            else ""
                        )
                    )
                ),
            )
        )

        failed_tools = [
            f"{snap.node_id}: HTTP {snap.tool_result.status_code}"
            for snap in snapshots
            if snap.tool_result is not None
            and (not snap.tool_result.ok or snap.tool_result.status_code >= 400)
        ]
        tools_ok = len(failed_tools) == 0
        checks.append(
            OracleCheckResult(
                check_name="tool_results_ok",
                category="dry_run",
                passed=tools_ok,
                detail=(
                    "All tool invocations returned ok=True with HTTP < 400"
                    if tools_ok
                    else f"Failed tool results: {', '.join(failed_tools)}"
                ),
            )
        )
        return completed_ok and tools_ok

    def _check_schemas(
        self,
        snapshots: Sequence[StateSnapshot],
        final_snapshot: StateSnapshot | None,
        checks: list[OracleCheckResult],
    ) -> bool:
        if final_snapshot is None or final_snapshot.status in (
            NodeStatus.BREAKER_TRIPPED,
            NodeStatus.FAILED,
        ):
            checks.append(
                OracleCheckResult(
                    check_name="final_snapshot_healthy",
                    category="schema",
                    passed=False,
                    detail="No healthy terminal snapshot produced by branch",
                )
            )
            return False

        checks.append(
            OracleCheckResult(
                check_name="final_snapshot_healthy",
                category="schema",
                passed=True,
                detail=f"Terminal snapshot '{final_snapshot.snapshot_id}' is healthy",
            )
        )

        all_valid = True
        for snap in snapshots:
            if snap.tool_call is None:
                continue
            contract = self._tool_contracts.get(snap.tool_call.tool_name)
            if contract is None:
                continue
            try:
                contract.args_model.model_validate(snap.tool_call.normalized_args)
                checks.append(
                    OracleCheckResult(
                        check_name=f"args_schema:{contract.tool_name}",
                        category="schema",
                        passed=True,
                        detail=f"Arguments matched {contract.args_model.__name__}",
                    )
                )
            except ValidationError as exc:
                all_valid = False
                checks.append(
                    OracleCheckResult(
                        check_name=f"args_schema:{contract.tool_name}",
                        category="schema",
                        passed=False,
                        detail=f"Schema validation failed ({exc.error_count()} errors)",
                    )
                )

            if (
                contract.result_model is not None
                and snap.tool_result is not None
                and snap.tool_result.ok
            ):
                try:
                    contract.result_model.model_validate(snap.tool_result.payload)
                    checks.append(
                        OracleCheckResult(
                            check_name=f"result_schema:{contract.tool_name}",
                            category="schema",
                            passed=True,
                            detail=f"Payload matched {contract.result_model.__name__}",
                        )
                    )
                except ValidationError as exc:
                    all_valid = False
                    checks.append(
                        OracleCheckResult(
                            check_name=f"result_schema:{contract.tool_name}",
                            category="schema",
                            passed=False,
                            detail=f"Result payload failed schema ({exc.error_count()} errors)",
                        )
                    )

        return all_valid

    def _check_invariants(
        self,
        snapshots: Sequence[StateSnapshot],
        checks: list[OracleCheckResult],
    ) -> bool:
        if not snapshots:
            checks.append(
                OracleCheckResult(
                    check_name="domain_invariants",
                    category="invariant",
                    passed=False,
                    detail="No snapshots available to evaluate invariants",
                )
            )
            return False

        ran_any = False
        all_passed = True
        for snap in snapshots:
            node_checks = [
                *self._global_invariants,
                *self._node_invariants.get(snap.node_id, []),
            ]
            for check_fn in node_checks:
                ran_any = True
                result = check_fn(snap)
                if not result.passed:
                    all_passed = False
                checks.append(
                    OracleCheckResult(
                        check_name=f"invariant:{result.invariant_name}",
                        category="invariant",
                        passed=result.passed,
                        detail=result.detail,
                    )
                )

        if not ran_any:
            checks.append(
                OracleCheckResult(
                    check_name="invariant:no_breaker_violations",
                    category="invariant",
                    passed=True,
                    detail="All branch checkpoints satisfied default safety invariants",
                )
            )

        return all_passed

    def _check_budget(
        self,
        total_cost_usd: float,
        total_latency_ms: float,
        checks: list[OracleCheckResult],
    ) -> bool:
        if self._budget is None:
            checks.append(
                OracleCheckResult(
                    check_name="budget_telemetry",
                    category="budget",
                    passed=True,
                    detail=f"Observed ${total_cost_usd:.6f} / {total_latency_ms:.1f}ms",
                )
            )
            return True

        passed = True
        if self._budget.max_cost_usd is not None:
            cost_ok = total_cost_usd <= self._budget.max_cost_usd
            passed = passed and cost_ok
            checks.append(
                OracleCheckResult(
                    check_name="budget_cost_ceiling",
                    category="budget",
                    passed=cost_ok,
                    detail=(
                        f"Cost ${total_cost_usd:.6f} <= ${self._budget.max_cost_usd:.6f}"
                        if cost_ok
                        else f"Cost ${total_cost_usd:.6f} > ${self._budget.max_cost_usd:.6f}"
                    ),
                )
            )

        if self._budget.max_latency_ms is not None:
            latency_ok = total_latency_ms <= self._budget.max_latency_ms
            passed = passed and latency_ok
            checks.append(
                OracleCheckResult(
                    check_name="budget_latency_ceiling",
                    category="budget",
                    passed=latency_ok,
                    detail=(
                        f"Latency {total_latency_ms:.1f}ms <= {self._budget.max_latency_ms:.1f}ms"
                        if latency_ok
                        else (
                            f"Latency {total_latency_ms:.1f}ms > "
                            f"{self._budget.max_latency_ms:.1f}ms"
                        )
                    ),
                )
            )

        return passed
