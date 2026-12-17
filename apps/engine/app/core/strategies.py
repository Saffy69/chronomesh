"""Declarative recovery strategies for counterfactual self-healing branches.

All strategies produce typed, inspectable StrategyPatch objects and structured
GuardrailPolicy candidates without dynamic code evaluation.
"""

from __future__ import annotations

import copy
import hashlib
from dataclasses import dataclass, field
from typing import Any, Protocol
from uuid import uuid4

from app.core.triage import (
    STRATEGY_CONTEXT_SURGEON,
    STRATEGY_MODEL_FAILOVER,
    STRATEGY_SCHEMA_ADAPTER,
    RewindPlan,
)
from app.schemas.common import PolicyType
from app.schemas.healing import GuardrailPolicy
from app.schemas.snapshot import StateSnapshot


@dataclass(frozen=True, slots=True)
class StrategyPatch:
    """Declarative state and policy patch applied to a single counterfactual fork."""

    strategy_name: str
    hypothesis: str
    memory_patch: dict[str, Any] = field(default_factory=dict)
    override_model_id: str | None = None
    override_system_instruction: str | None = None
    compacted_messages: list[dict[str, Any]] | None = None
    candidate_policy: GuardrailPolicy | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


class RecoveryStrategy(Protocol):
    """Contract implemented by all ChronoMesh counterfactual recovery strategies."""

    @property
    def name(self) -> str: ...

    def build_patch(
        self,
        *,
        rewind_plan: RewindPlan,
        source_snapshot: StateSnapshot,
        scenario_id: str,
    ) -> StrategyPatch: ...


def _policy_id(prefix: str) -> str:
    return f"pol_{prefix}_{uuid4().hex[:8]}"


def _coerce_currency_to_cents(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value * 100
    if isinstance(value, float):
        return round(value * 100)
    if isinstance(value, str):
        cleaned = value.strip().lstrip("$")
        try:
            return round(float(cleaned) * 100)
        except ValueError:
            return None
    return None


class SchemaAndPayloadAdapter:
    """Strategy A: Adapts tool schemas, field renames, type coercions, and idempotency guards."""

    @property
    def name(self) -> str:
        return STRATEGY_SCHEMA_ADAPTER

    def build_patch(
        self,
        *,
        rewind_plan: RewindPlan,
        source_snapshot: StateSnapshot,
        scenario_id: str,
    ) -> StrategyPatch:
        event = rewind_plan.breaker_event
        observed = event.observed_value
        raw_payload = observed.get("payload")
        payload_dict: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
        summary_lower = event.diagnostic_summary.lower()
        error_type = str(observed.get("error_type") or payload_dict.get("error") or "").lower()

        # Case 1: Idempotency conflict (HTTP 409 / duplicate non-idempotent side-effect)
        if (
            observed.get("status_code") == 409
            or "idempotency" in error_type
            or "idempotency" in summary_lower
        ):
            tx_ref = str(
                payload_dict.get("transaction_ref")
                or source_snapshot.memory_state.get("order_id")
                or source_snapshot.memory_state.get("transaction_id")
                or event.node_id
            )
            key_seed = f"{event.run_id}:{event.node_id}:{tx_ref}".encode()
            digest = hashlib.sha256(key_seed).hexdigest()[:16]
            idem_key = f"idem_{digest}"
            policy = GuardrailPolicy(
                policy_id=_policy_id("idem"),
                scenario_id=scenario_id,
                target_node_id=event.node_id,
                policy_type=PolicyType.IDEMPOTENCY_GUARD,
                name=f"Idempotency Guard ({event.node_id})",
                description=(
                    f"Inject deterministic idempotency_key header on '{event.node_id}' "
                    f"to prevent duplicate side-effects."
                ),
                rule_spec={
                    "header_field": "idempotency_key",
                    "key_prefix": "idem_",
                    "dedupe_scope": "run_and_transaction",
                },
                source_run_id=event.run_id,
                source_breaker_reason=event.reason,
            )
            return StrategyPatch(
                strategy_name=self.name,
                hypothesis=(
                    f"Attach deterministic idempotency_key ('{idem_key}') via IDEMPOTENCY_GUARD "
                    f"policy before re-executing '{event.node_id}'."
                ),
                memory_patch={"idempotency_key": idem_key},
                candidate_policy=policy,
                metadata={"mode": "idempotency_guard", "idempotency_key": idem_key},
            )

        # Case 2: SQL read-only or hallucinated column alias violation
        if "sql" in event.invariant_name.lower() or "sql" in summary_lower:
            alias_map = (
                dict(event.expected_contract.get("column_aliases", {}))
                if isinstance(event.expected_contract.get("column_aliases"), dict)
                else {}
            )
            policy = GuardrailPolicy(
                policy_id=_policy_id("sql"),
                scenario_id=scenario_id,
                target_node_id=event.node_id,
                policy_type=PolicyType.SQL_READ_ONLY_GUARD,
                name=f"SQL Read-Only & Alias Guard ({event.node_id})",
                description=(
                    f"Enforce read-only SELECT queries and rewrite deprecated column aliases "
                    f"before executing SQL on '{event.node_id}'."
                ),
                rule_spec={
                    "allow_statements": ["SELECT"],
                    "block_keywords": ["DROP", "DELETE", "UPDATE", "INSERT", "ALTER", "TRUNCATE"],
                    "column_aliases": alias_map,
                },
                source_run_id=event.run_id,
                source_breaker_reason=event.reason,
            )
            return StrategyPatch(
                strategy_name=self.name,
                hypothesis=(
                    f"Enforce read-only SQL guardrail and column alias mapping on "
                    f"'{event.node_id}'."
                ),
                memory_patch={"sql_read_only_enforced": True, "sql_column_aliases": alias_map},
                candidate_policy=policy,
                metadata={"mode": "sql_read_only_guard", "column_aliases": alias_map},
            )

        # Case 3: Schema drift / payload field rename & type coercion
        legacy_field = str(
            payload_dict.get("deprecated_field")
            or observed.get("deprecated_field")
            or "amount"
        )
        expected_field = str(
            payload_dict.get("missing_field")
            or observed.get("missing_field")
            or "amount_cents"
        )
        expected_type = str(
            payload_dict.get("expected_type")
            or observed.get("expected_type")
            or "integer"
        )

        memory_patch: dict[str, Any] = {}
        coercion = "identity"
        if legacy_field in source_snapshot.memory_state:
            raw_val = source_snapshot.memory_state[legacy_field]
            if expected_field.endswith("_cents") and expected_type == "integer":
                cents = _coerce_currency_to_cents(raw_val)
                if cents is not None:
                    memory_patch[expected_field] = cents
                    coercion = "multiply_100_round_int"
            else:
                memory_patch[expected_field] = raw_val

        policy = GuardrailPolicy(
            policy_id=_policy_id("adapter"),
            scenario_id=scenario_id,
            target_node_id=event.node_id,
            policy_type=PolicyType.PRE_TOOL_ADAPTER,
            name=f"Pre-Tool Schema Adapter ({legacy_field} -> {expected_field})",
            description=(
                f"Deterministically map deprecated field '{legacy_field}' to "
                f"'{expected_field}' ({expected_type}) before invoking '{event.node_id}'."
            ),
            rule_spec={
                "field_renames": {legacy_field: expected_field},
                "coercions": {expected_field: coercion},
                "expected_type": expected_type,
                "drop_legacy_fields": [legacy_field],
            },
            source_run_id=event.run_id,
            source_breaker_reason=event.reason,
        )
        return StrategyPatch(
            strategy_name=self.name,
            hypothesis=(
                f"Adapt payload field '{legacy_field}' -> '{expected_field}' ({expected_type}) "
                f"via PRE_TOOL_ADAPTER guardrail on '{event.node_id}'."
            ),
            memory_patch=memory_patch,
            candidate_policy=policy,
            metadata={
                "mode": "pre_tool_adapter",
                "legacy_field": legacy_field,
                "expected_field": expected_field,
                "coercion": coercion,
            },
        )


class ModelAndProviderFailover:
    """Strategy B: Routes execution to a healthy failover model/provider."""

    def __init__(
        self,
        *,
        primary_model: str = "gemini-2.5-flash",
        fallback_model: str = "gpt-4o-mini",
    ) -> None:
        self._primary_model = primary_model
        self._fallback_model = fallback_model

    @property
    def name(self) -> str:
        return STRATEGY_MODEL_FAILOVER

    def build_patch(
        self,
        *,
        rewind_plan: RewindPlan,
        source_snapshot: StateSnapshot,
        scenario_id: str,
    ) -> StrategyPatch:
        event = rewind_plan.breaker_event
        current_model = source_snapshot.model_id
        target_model = (
            self._primary_model if current_model == self._fallback_model else self._fallback_model
        )

        policy = GuardrailPolicy(
            policy_id=_policy_id("failover"),
            scenario_id=scenario_id,
            target_node_id=event.node_id,
            policy_type=PolicyType.PROVIDER_FAILOVER,
            name=f"Provider Failover ({current_model} -> {target_model})",
            description=(
                f"Route '{event.node_id}' away from throttled or degraded model "
                f"'{current_model}' to '{target_model}'."
            ),
            rule_spec={
                "from_model": current_model,
                "to_model": target_model,
                "trigger_status_codes": [429, 502, 503, 504],
                "max_retries": 0,
            },
            source_run_id=event.run_id,
            source_breaker_reason=event.reason,
        )
        return StrategyPatch(
            strategy_name=self.name,
            hypothesis=(
                f"Fail over '{event.node_id}' from '{current_model}' to '{target_model}' "
                f"with PROVIDER_FAILOVER guardrail."
            ),
            override_model_id=target_model,
            candidate_policy=policy,
            metadata={"from_model": current_model, "to_model": target_model},
        )


def _compact_text_block(text: str, *, max_chars: int) -> tuple[str, int]:
    """Strip repetitive transient log noise and bound length deterministically."""
    lines = text.splitlines()
    kept: list[str] = []
    omitted = 0
    seen_prefixes: dict[str, int] = {}

    for line in lines:
        if "TRANSIENT_RESET" in line or "kube-proxy/pod-api-" in line:
            omitted += 1
            continue
        prefix = line[:48]
        count = seen_prefixes.get(prefix, 0) + 1
        seen_prefixes[prefix] = count
        if count > 3:
            omitted += 1
            continue
        kept.append(line)

    compacted = "\n".join(kept).strip()
    if omitted > 0:
        marker = f"[context-surgeon: omitted {omitted} repetitive/transient lines]"
        compacted = f"{compacted}\n{marker}".strip() if compacted else marker

    if len(compacted) > max_chars:
        head = max_chars // 2
        tail = max_chars - head - 32
        compacted = f"{compacted[:head]}\n...[truncated]...\n{compacted[-max(tail, 0):]}"

    return compacted, omitted


class ContextSurgeon:
    """Strategy C: Compacts poisoned/bloated messages and memory to restore token headroom."""

    def __init__(
        self,
        *,
        max_message_chars: int = 800,
        max_memory_value_chars: int = 1200,
        max_messages: int = 12,
    ) -> None:
        self._max_message_chars = max_message_chars
        self._max_memory_value_chars = max_memory_value_chars
        self._max_messages = max_messages

    @property
    def name(self) -> str:
        return STRATEGY_CONTEXT_SURGEON

    def build_patch(
        self,
        *,
        rewind_plan: RewindPlan,
        source_snapshot: StateSnapshot,
        scenario_id: str,
    ) -> StrategyPatch:
        event = rewind_plan.breaker_event
        original_messages = copy.deepcopy(source_snapshot.messages)
        if len(original_messages) > self._max_messages:
            # Keep initial system/user framing plus the most recent turns.
            tail_count = self._max_messages - 2
            original_messages = original_messages[:2] + original_messages[-tail_count:]

        total_chars_before = 0
        total_chars_after = 0
        total_lines_omitted = 0
        compacted_messages: list[dict[str, Any]] = []

        for msg in original_messages:
            content = msg.get("content", "")
            if isinstance(content, str):
                total_chars_before += len(content)
                new_content, omitted = _compact_text_block(
                    content, max_chars=self._max_message_chars
                )
                total_chars_after += len(new_content)
                total_lines_omitted += omitted
                compacted_messages.append({**msg, "content": new_content})
            else:
                compacted_messages.append(msg)

        memory_patch: dict[str, Any] = {}
        for key, value in source_snapshot.memory_state.items():
            if isinstance(value, str) and len(value) > self._max_memory_value_chars:
                total_chars_before += len(value)
                cleaned, omitted = _compact_text_block(
                    value, max_chars=self._max_memory_value_chars
                )
                total_chars_after += len(cleaned)
                total_lines_omitted += omitted
                memory_patch[key] = cleaned

        policy = GuardrailPolicy(
            policy_id=_policy_id("compact"),
            scenario_id=scenario_id,
            target_node_id=event.node_id,
            policy_type=PolicyType.CONTEXT_COMPACTION,
            name=f"Context Compaction Guard ({event.node_id})",
            description=(
                f"Strip transient log noise and bound message/memory token size "
                f"before executing '{event.node_id}'."
            ),
            rule_spec={
                "max_message_chars": self._max_message_chars,
                "max_messages": self._max_messages,
                "strip_patterns": ["TRANSIENT_RESET", "kube-proxy/pod-api-"],
                "deduplicate_lines": True,
            },
            source_run_id=event.run_id,
            source_breaker_reason=event.reason,
        )
        return StrategyPatch(
            strategy_name=self.name,
            hypothesis=(
                f"Compact bloated context ({total_chars_before // 4} -> "
                f"{total_chars_after // 4} est. tokens, {total_lines_omitted} noise lines "
                f"removed) and attach CONTEXT_COMPACTION guardrail."
            ),
            memory_patch=memory_patch,
            compacted_messages=compacted_messages,
            candidate_policy=policy,
            metadata={
                "tokens_before": total_chars_before // 4,
                "tokens_after": total_chars_after // 4,
                "lines_omitted": total_lines_omitted,
            },
        )


def default_recovery_strategies(
    *,
    primary_model: str = "gemini-2.5-flash",
    fallback_model: str = "gpt-4o-mini",
) -> dict[str, RecoveryStrategy]:
    """Return the canonical map of ChronoMesh's 3 built-in recovery strategies."""
    strategies: list[RecoveryStrategy] = [
        SchemaAndPayloadAdapter(),
        ModelAndProviderFailover(primary_model=primary_model, fallback_model=fallback_model),
        ContextSurgeon(),
    ]
    return {strategy.name: strategy for strategy in strategies}
