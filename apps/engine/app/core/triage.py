"""Deterministic root-cause triage mapping breaker signals to rewind depth and strategies."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from app.schemas.common import BreakerReason
from app.schemas.healing import BreakerEvent
from app.schemas.snapshot import StateSnapshot

STRATEGY_SCHEMA_ADAPTER = "SchemaAndPayloadAdapter"
STRATEGY_MODEL_FAILOVER = "ModelAndProviderFailover"
STRATEGY_CONTEXT_SURGEON = "ContextSurgeon"


@dataclass(frozen=True, slots=True)
class StrategyCandidate:
    """Ranked remediation strategy selected by root-cause triage."""

    strategy_name: str
    priority: int
    confidence: float
    hypothesis: str


@dataclass(frozen=True, slots=True)
class RewindPlan:
    """Deterministic rewind target and ranked recovery strategies for a tripped run."""

    run_id: str
    breaker_event: BreakerEvent
    tripped_snapshot_id: str
    rewind_snapshot_id: str
    rewind_depth: int
    resume_node_id: str
    replay_source_node: bool
    root_cause_summary: str
    ranked_strategies: tuple[StrategyCandidate, ...]


def _is_idempotency_conflict(event: BreakerEvent) -> bool:
    observed = event.observed_value
    error_type = str(observed.get("error_type", "")).lower()
    status_code = observed.get("status_code")
    summary = event.diagnostic_summary.lower()
    return (
        status_code == 409
        or "idempotency" in error_type
        or "idempotency" in summary
        or "duplicate" in summary
    )


def _rank_strategies(event: BreakerEvent) -> tuple[StrategyCandidate, ...]:
    reason = event.reason

    if reason == BreakerReason.SCHEMA_VIOLATION:
        return (
            StrategyCandidate(
                strategy_name=STRATEGY_SCHEMA_ADAPTER,
                priority=1,
                confidence=0.94,
                hypothesis=(
                    "Adapt tool payload fields and types at the pre-tool boundary to satisfy "
                    "the updated contract without changing downstream agent logic."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_MODEL_FAILOVER,
                priority=2,
                confidence=0.45,
                hypothesis=(
                    "Route the step to the failover model in case structured argument generation "
                    "regressed on the primary provider."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_CONTEXT_SURGEON,
                priority=3,
                confidence=0.25,
                hypothesis=(
                    "Compact conversation history to eliminate stale schema examples before "
                    "re-invoking the node."
                ),
            ),
        )

    if reason == BreakerReason.TOOL_HTTP_ERROR and _is_idempotency_conflict(event):
        return (
            StrategyCandidate(
                strategy_name=STRATEGY_SCHEMA_ADAPTER,
                priority=1,
                confidence=0.95,
                hypothesis=(
                    "Inject a deterministic idempotency_key guard before side-effecting tool "
                    "execution to prevent duplicate transactions."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_MODEL_FAILOVER,
                priority=2,
                confidence=0.35,
                hypothesis=(
                    "Switch to the failover model route to verify whether the conflict was "
                    "caused by duplicate tool invocation."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_CONTEXT_SURGEON,
                priority=3,
                confidence=0.20,
                hypothesis=(
                    "Trim redundant retry context before replaying the side-effecting node."
                ),
            ),
        )

    if reason in (BreakerReason.TOOL_HTTP_ERROR, BreakerReason.LATENCY_TIMEOUT):
        return (
            StrategyCandidate(
                strategy_name=STRATEGY_MODEL_FAILOVER,
                priority=1,
                confidence=0.92,
                hypothesis=(
                    "Fail over from the throttled or slow primary provider to the secondary "
                    "model route with a persistent provider-failover guardrail."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_CONTEXT_SURGEON,
                priority=2,
                confidence=0.42,
                hypothesis=(
                    "Compact prompt and tool context to reduce token load and tail latency."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_SCHEMA_ADAPTER,
                priority=3,
                confidence=0.22,
                hypothesis=(
                    "Normalize tool arguments and attach an idempotency key before retrying."
                ),
            ),
        )

    if reason in (
        BreakerReason.CONTEXT_OVERFLOW,
        BreakerReason.SEMANTIC_LOOP,
        BreakerReason.BUDGET_EXCEEDED,
    ):
        return (
            StrategyCandidate(
                strategy_name=STRATEGY_CONTEXT_SURGEON,
                priority=1,
                confidence=0.93,
                hypothesis=(
                    "Strip repetitive noise and compact bloated messages/logs to restore token "
                    "headroom and break degenerate retry loops."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_MODEL_FAILOVER,
                priority=2,
                confidence=0.58,
                hypothesis=(
                    "Fail over to a lower-cost, lower-latency model route to stay within budget."
                ),
            ),
            StrategyCandidate(
                strategy_name=STRATEGY_SCHEMA_ADAPTER,
                priority=3,
                confidence=0.28,
                hypothesis=(
                    "Enforce deterministic pre-tool payload normalization to prevent repeated "
                    "malformed calls."
                ),
            ),
        )

    # BreakerReason.INVARIANT_VIOLATION or any future domain invariant failure.
    return (
        StrategyCandidate(
            strategy_name=STRATEGY_SCHEMA_ADAPTER,
            priority=1,
            confidence=0.88,
            hypothesis=(
                "Attach a structured pre-tool guardrail adapter to enforce the violated "
                "domain invariant before execution."
            ),
        ),
        StrategyCandidate(
            strategy_name=STRATEGY_CONTEXT_SURGEON,
            priority=2,
            confidence=0.52,
            hypothesis=(
                "Prune noisy or conflicting state context that led the agent to violate "
                "the invariant."
            ),
        ),
        StrategyCandidate(
            strategy_name=STRATEGY_MODEL_FAILOVER,
            priority=3,
            confidence=0.40,
            hypothesis=(
                "Fail over to the secondary model provider for an independent reasoning pass."
            ),
        ),
    )


def _desired_rewind_depth(event: BreakerEvent) -> int:
    if event.reason == BreakerReason.SEMANTIC_LOOP:
        return max(2, event.recommended_rewind_depth)
    if event.reason == BreakerReason.CONTEXT_OVERFLOW:
        return max(1, event.recommended_rewind_depth)
    return max(1, event.recommended_rewind_depth)


class RootCauseTriage:
    """Analyzes a BreakerEvent + ancestor chain to produce a deterministic RewindPlan."""

    def analyze(
        self,
        breaker_event: BreakerEvent,
        ancestor_chain: Sequence[StateSnapshot],
    ) -> RewindPlan:
        """Select optimal rewind snapshot S_{t-k} and rank candidate recovery strategies.

        `ancestor_chain` must be ordered root-first and end with the tripped snapshot
        (as returned by `ControlPlaneRepository.get_ancestor_chain`).
        """
        if not ancestor_chain:
            raise ValueError("ancestor_chain must contain at least the tripped snapshot")

        tripped_snapshot = ancestor_chain[-1]
        if tripped_snapshot.snapshot_id != breaker_event.snapshot_id:
            # Locate the exact tripped snapshot if callers passed a longer branch slice.
            matching_idx = next(
                (
                    i
                    for i, snap in enumerate(ancestor_chain)
                    if snap.snapshot_id == breaker_event.snapshot_id
                ),
                None,
            )
            if matching_idx is None:
                raise ValueError(
                    f"Tripped snapshot '{breaker_event.snapshot_id}' not found in ancestor_chain"
                )
            chain = list(ancestor_chain[: matching_idx + 1])
            tripped_snapshot = chain[-1]
        else:
            chain = list(ancestor_chain)

        max_depth = len(chain) - 1
        requested_depth = _desired_rewind_depth(breaker_event)
        effective_depth = min(requested_depth, max_depth)

        rewind_snapshot = chain[-1 - effective_depth]

        if effective_depth == 0:
            # The very first node in the workflow tripped; replay it directly with patched state.
            resume_node_id = tripped_snapshot.node_id
            replay_source_node = True
        else:
            # Replay starting from the step immediately after the rewound healthy ancestor.
            next_in_chain = chain[len(chain) - effective_depth]
            resume_node_id = next_in_chain.node_id
            replay_source_node = False

        ranked = _rank_strategies(breaker_event)
        summary = (
            f"Breaker '{breaker_event.invariant_name}' tripped at node '{breaker_event.node_id}' "
            f"({breaker_event.reason.value}); rewinding k={effective_depth} to snapshot "
            f"'{rewind_snapshot.snapshot_id}' (node '{rewind_snapshot.node_id}') and resuming "
            f"at '{resume_node_id}'. Top strategy: {ranked[0].strategy_name}."
        )

        return RewindPlan(
            run_id=breaker_event.run_id,
            breaker_event=breaker_event,
            tripped_snapshot_id=tripped_snapshot.snapshot_id,
            rewind_snapshot_id=rewind_snapshot.snapshot_id,
            rewind_depth=effective_depth,
            resume_node_id=resume_node_id,
            replay_source_node=replay_source_node,
            root_cause_summary=summary,
            ranked_strategies=ranked,
        )
