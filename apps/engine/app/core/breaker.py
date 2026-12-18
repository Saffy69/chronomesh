"""Deterministic circuit breakers evaluated after every checkpointed workflow step."""

from __future__ import annotations

import hashlib
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, ValidationError

from app.core.snapshot import canonical_json
from app.schemas.common import BreakerReason
from app.schemas.healing import BreakerEvent
from app.schemas.snapshot import StateSnapshot


@dataclass(frozen=True, slots=True)
class InvariantResult:
    """Outcome of a single domain-specific invariant check."""

    passed: bool
    invariant_name: str
    detail: str
    observed_value: dict[str, Any] = field(default_factory=dict)
    expected_contract: dict[str, Any] = field(default_factory=dict)
    recommended_rewind_depth: int = 1


InvariantCheck = Callable[[StateSnapshot], InvariantResult]


@dataclass(frozen=True, slots=True)
class ToolSchemaContract:
    """Pydantic contracts validating a tool's input arguments and optional success payload."""

    tool_name: str
    args_model: type[BaseModel]
    result_model: type[BaseModel] | None = None


@dataclass(frozen=True, slots=True)
class BudgetCeiling:
    """Hard resource caps enforced deterministically per branch."""

    max_cost_usd: float | None = None
    max_latency_ms: float | None = None
    max_context_tokens: int | None = None
    max_step_retries: int | None = None


def tool_call_fingerprint(tool_name: str, normalized_args: Mapping[str, Any]) -> str:
    """Compute a stable SHA-256 fingerprint for semantic retry-loop detection."""
    payload = canonical_json({"tool_name": tool_name, "args": dict(normalized_args)})
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def estimate_context_tokens(snapshot: StateSnapshot) -> int:
    """Return reported input tokens or a fast char-based estimate, whichever is larger."""
    text_chars = sum(len(str(msg.get("content", ""))) for msg in snapshot.messages)
    if snapshot.tool_result is not None and snapshot.tool_result.payload:
        text_chars += len(canonical_json(snapshot.tool_result.payload))
    approx_tokens = text_chars // 4
    return max(snapshot.telemetry.input_tokens, approx_tokens)


class CircuitBreaker:
    """Evaluates deterministic safety checks in strict priority order.

    Order of evaluation:
      1. Schema / tool contract validation and tool HTTP errors
      2. Semantic retry-loop detection within a rolling window
      3. Context, cost, latency, and retry budget ceilings
      4. Global and node-specific domain invariants
    """

    def __init__(
        self,
        *,
        tool_contracts: Mapping[str, ToolSchemaContract] | None = None,
        budget: BudgetCeiling | None = None,
        loop_window: int = 5,
        max_identical_tool_calls: int = 2,
        node_invariants: Mapping[str, Sequence[InvariantCheck]] | None = None,
        global_invariants: Sequence[InvariantCheck] | None = None,
    ) -> None:
        if loop_window < 2:
            raise ValueError("loop_window must be at least 2")
        if max_identical_tool_calls < 2:
            raise ValueError("max_identical_tool_calls must be at least 2")

        self._tool_contracts = dict(tool_contracts or {})
        self._budget = budget
        self._loop_window = loop_window
        self._max_identical_tool_calls = max_identical_tool_calls
        self._node_invariants = {
            node_id: list(checks) for node_id, checks in (node_invariants or {}).items()
        }
        self._global_invariants = list(global_invariants or [])

    def with_max_cost_ceiling(self, max_cost_usd: float) -> CircuitBreaker:
        """Return a clone whose branch cost ceiling is capped at `max_cost_usd`."""
        existing = self._budget
        if existing is None:
            capped_budget = BudgetCeiling(max_cost_usd=max_cost_usd)
        else:
            effective_max_cost = (
                min(existing.max_cost_usd, max_cost_usd)
                if existing.max_cost_usd is not None
                else max_cost_usd
            )
            capped_budget = BudgetCeiling(
                max_cost_usd=effective_max_cost,
                max_latency_ms=existing.max_latency_ms,
                max_context_tokens=existing.max_context_tokens,
                max_step_retries=existing.max_step_retries,
            )
        return CircuitBreaker(
            tool_contracts=self._tool_contracts,
            budget=capped_budget,
            loop_window=self._loop_window,
            max_identical_tool_calls=self._max_identical_tool_calls,
            node_invariants=self._node_invariants,
            global_invariants=self._global_invariants,
        )

    def evaluate(
        self,
        snapshot: StateSnapshot,
        *,
        history: Sequence[StateSnapshot] = (),
        cumulative_cost_usd: float = 0.0,
        cumulative_latency_ms: float = 0.0,
    ) -> BreakerEvent | None:
        """Run all deterministic checks against `snapshot` and return the first trip, if any."""
        schema_trip = self._check_schema_and_tool_contract(snapshot)
        if schema_trip is not None:
            return schema_trip

        loop_trip = self._check_semantic_loop(snapshot, history)
        if loop_trip is not None:
            return loop_trip

        budget_trip = self._check_budgets(
            snapshot,
            cumulative_cost_usd=cumulative_cost_usd,
            cumulative_latency_ms=cumulative_latency_ms,
        )
        if budget_trip is not None:
            return budget_trip

        return self._check_invariants(snapshot)

    def _check_schema_and_tool_contract(self, snapshot: StateSnapshot) -> BreakerEvent | None:
        tool_call = snapshot.tool_call
        tool_result = snapshot.tool_result
        contract = (
            self._tool_contracts.get(tool_call.tool_name) if tool_call is not None else None
        )

        if tool_call is not None and contract is not None:
            try:
                contract.args_model.model_validate(tool_call.normalized_args)
            except ValidationError as exc:
                return self._make_event(
                    snapshot=snapshot,
                    reason=BreakerReason.SCHEMA_VIOLATION,
                    invariant_name=f"tool_args_schema:{contract.tool_name}",
                    diagnostic_summary=(
                        f"Tool '{contract.tool_name}' arguments failed schema validation: "
                        f"{exc.error_count()} validation error(s)"
                    ),
                    observed_value={
                        "tool_name": tool_call.tool_name,
                        "args": tool_call.normalized_args,
                        "errors": exc.errors(include_url=False),
                    },
                    expected_contract=contract.args_model.model_json_schema(),
                    recommended_rewind_depth=1,
                )

        if tool_result is not None and not tool_result.ok:
            error_type = (tool_result.error_type or "").lower()
            is_schema_error = tool_result.status_code in (400, 422) or error_type in {
                "schema_drift",
                "schema_violation",
                "validation_error",
            }
            reason = (
                BreakerReason.SCHEMA_VIOLATION
                if is_schema_error
                else BreakerReason.TOOL_HTTP_ERROR
            )
            tool_name = tool_call.tool_name if tool_call is not None else snapshot.node_id
            return self._make_event(
                snapshot=snapshot,
                reason=reason,
                invariant_name=f"tool_execution:{tool_name}",
                diagnostic_summary=(
                    tool_result.error_message
                    or f"Tool '{tool_name}' failed with HTTP {tool_result.status_code}"
                ),
                observed_value={
                    "tool_name": tool_name,
                    "status_code": tool_result.status_code,
                    "error_type": tool_result.error_type,
                    "payload": tool_result.payload,
                },
                expected_contract={"ok": True, "status_code": 200},
                recommended_rewind_depth=1,
            )

        if (
            tool_result is not None
            and tool_result.ok
            and contract is not None
            and contract.result_model is not None
        ):
            try:
                contract.result_model.model_validate(tool_result.payload)
            except ValidationError as exc:
                return self._make_event(
                    snapshot=snapshot,
                    reason=BreakerReason.SCHEMA_VIOLATION,
                    invariant_name=f"tool_result_schema:{contract.tool_name}",
                    diagnostic_summary=(
                        f"Tool '{contract.tool_name}' response payload failed schema validation"
                    ),
                    observed_value={
                        "tool_name": contract.tool_name,
                        "payload": tool_result.payload,
                        "errors": exc.errors(include_url=False),
                    },
                    expected_contract=contract.result_model.model_json_schema(),
                    recommended_rewind_depth=1,
                )

        return None

    def _check_semantic_loop(
        self,
        snapshot: StateSnapshot,
        history: Sequence[StateSnapshot],
    ) -> BreakerEvent | None:
        if snapshot.tool_call is None:
            return None

        current_fp = tool_call_fingerprint(
            snapshot.tool_call.tool_name,
            snapshot.tool_call.normalized_args,
        )
        branch_history = [s for s in history if s.branch_id == snapshot.branch_id]
        recent = branch_history[-(self._loop_window - 1) :]

        matches = 1
        for prior in recent:
            if prior.tool_call is None:
                continue
            prior_fp = tool_call_fingerprint(
                prior.tool_call.tool_name,
                prior.tool_call.normalized_args,
            )
            if prior_fp == current_fp:
                matches += 1

        if matches >= self._max_identical_tool_calls:
            return self._make_event(
                snapshot=snapshot,
                reason=BreakerReason.SEMANTIC_LOOP,
                invariant_name="semantic_retry_loop",
                diagnostic_summary=(
                    f"Detected {matches} identical invocations of "
                    f"'{snapshot.tool_call.tool_name}' within the last {self._loop_window} steps"
                ),
                observed_value={
                    "tool_name": snapshot.tool_call.tool_name,
                    "args_fingerprint": current_fp,
                    "repeat_count": matches,
                    "window_size": self._loop_window,
                },
                expected_contract={
                    "max_identical_tool_calls": self._max_identical_tool_calls - 1,
                },
                recommended_rewind_depth=2,
            )

        return None

    def _check_budgets(
        self,
        snapshot: StateSnapshot,
        *,
        cumulative_cost_usd: float,
        cumulative_latency_ms: float,
    ) -> BreakerEvent | None:
        if self._budget is None:
            return None

        if self._budget.max_context_tokens is not None:
            observed_tokens = estimate_context_tokens(snapshot)
            if observed_tokens > self._budget.max_context_tokens:
                return self._make_event(
                    snapshot=snapshot,
                    reason=BreakerReason.CONTEXT_OVERFLOW,
                    invariant_name="context_token_ceiling",
                    diagnostic_summary=(
                        f"Context size ({observed_tokens} tokens) exceeded ceiling "
                        f"({self._budget.max_context_tokens} tokens)"
                    ),
                    observed_value={"context_tokens": observed_tokens},
                    expected_contract={"max_context_tokens": self._budget.max_context_tokens},
                    recommended_rewind_depth=1,
                )

        total_cost = round(cumulative_cost_usd + snapshot.telemetry.cost_usd, 6)
        if self._budget.max_cost_usd is not None and total_cost > self._budget.max_cost_usd:
            return self._make_event(
                snapshot=snapshot,
                reason=BreakerReason.BUDGET_EXCEEDED,
                invariant_name="cost_budget_ceiling",
                diagnostic_summary=(
                    f"Branch cost (${total_cost:.6f}) exceeded ceiling "
                    f"(${self._budget.max_cost_usd:.6f})"
                ),
                observed_value={"cumulative_cost_usd": total_cost},
                expected_contract={"max_cost_usd": self._budget.max_cost_usd},
                recommended_rewind_depth=1,
            )

        total_latency = round(cumulative_latency_ms + snapshot.telemetry.latency_ms, 3)
        if (
            self._budget.max_latency_ms is not None
            and total_latency > self._budget.max_latency_ms
        ):
            return self._make_event(
                snapshot=snapshot,
                reason=BreakerReason.LATENCY_TIMEOUT,
                invariant_name="latency_budget_ceiling",
                diagnostic_summary=(
                    f"Branch latency ({total_latency:.1f}ms) exceeded ceiling "
                    f"({self._budget.max_latency_ms:.1f}ms)"
                ),
                observed_value={"cumulative_latency_ms": total_latency},
                expected_contract={"max_latency_ms": self._budget.max_latency_ms},
                recommended_rewind_depth=1,
            )

        if (
            self._budget.max_step_retries is not None
            and snapshot.telemetry.retries > self._budget.max_step_retries
        ):
            return self._make_event(
                snapshot=snapshot,
                reason=BreakerReason.BUDGET_EXCEEDED,
                invariant_name="step_retry_ceiling",
                diagnostic_summary=(
                    f"Step retries ({snapshot.telemetry.retries}) exceeded ceiling "
                    f"({self._budget.max_step_retries})"
                ),
                observed_value={"retries": snapshot.telemetry.retries},
                expected_contract={"max_step_retries": self._budget.max_step_retries},
                recommended_rewind_depth=1,
            )

        return None

    def _check_invariants(self, snapshot: StateSnapshot) -> BreakerEvent | None:
        checks = [*self._global_invariants, *self._node_invariants.get(snapshot.node_id, [])]
        for check in checks:
            result = check(snapshot)
            if not result.passed:
                return self._make_event(
                    snapshot=snapshot,
                    reason=BreakerReason.INVARIANT_VIOLATION,
                    invariant_name=result.invariant_name,
                    diagnostic_summary=result.detail,
                    observed_value=result.observed_value,
                    expected_contract=result.expected_contract,
                    recommended_rewind_depth=result.recommended_rewind_depth,
                )
        return None

    @staticmethod
    def _make_event(
        *,
        snapshot: StateSnapshot,
        reason: BreakerReason,
        invariant_name: str,
        diagnostic_summary: str,
        observed_value: dict[str, Any],
        expected_contract: dict[str, Any],
        recommended_rewind_depth: int,
    ) -> BreakerEvent:
        return BreakerEvent(
            breaker_id=f"brk_{uuid4().hex[:12]}",
            run_id=snapshot.run_id,
            snapshot_id=snapshot.snapshot_id,
            node_id=snapshot.node_id,
            reason=reason,
            invariant_name=invariant_name,
            diagnostic_summary=diagnostic_summary,
            observed_value=observed_value,
            expected_contract=expected_contract,
            recommended_rewind_depth=max(0, min(5, recommended_rewind_depth)),
        )
