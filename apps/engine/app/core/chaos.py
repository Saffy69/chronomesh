"""Deterministic 4-mode Chaos Fault Proxy for testing agent self-healing."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.schemas.common import ChaosFaultType, PolicyType, ToolResultRecord
from app.schemas.healing import ChaosFaultConfig, GuardrailPolicy

# Realistic noisy log line used to build deterministic ~40K-token context payloads.
_POISON_LOG_TEMPLATE = (
    "2026-12-17T08:14:{sec:02d}.{ms:03d}Z WARN [kube-proxy/pod-api-{idx:04d}] "
    "upstream keepalive reset while draining conn_id=0x{idx:06x} retry_bucket=burst "
    "trace_span=sp_{idx:05d} bytes_discarded=4096 status=TRANSIENT_RESET\n"
)


@dataclass(frozen=True, slots=True)
class SchemaDriftSpec:
    """Contract mismatch simulated when SCHEMA_DRIFT fault mode is active."""

    legacy_field: str = "amount"
    expected_field: str = "amount_cents"
    expected_type: str = "integer"


@dataclass(frozen=True, slots=True)
class ChaosOutcome:
    """Result of passing a node/tool invocation through the ChaosFaultProxy."""

    injected: bool
    fault_type: ChaosFaultType | None = None
    bypassed_by_policy_id: str | None = None
    tool_result: ToolResultRecord | None = None
    poisoned_text: str | None = None
    estimated_tokens: int = 0


def generate_poisoned_context(target_tokens: int = 40_000) -> str:
    """Generate a deterministic noisy log dump of approximately `target_tokens` tokens."""
    target_chars = max(400, target_tokens * 4)
    chunks: list[str] = []
    total_chars = 0
    idx = 0
    while total_chars < target_chars:
        line = _POISON_LOG_TEMPLATE.format(sec=idx % 60, ms=(idx * 37) % 1000, idx=idx)
        chunks.append(line)
        total_chars += len(line)
        idx += 1
    return "".join(chunks)


def _find_matching_policy(
    policies: Sequence[GuardrailPolicy],
    *,
    policy_type: PolicyType,
    node_id: str,
) -> GuardrailPolicy | None:
    for policy in policies:
        if not policy.enabled:
            continue
        if policy.policy_type != policy_type:
            continue
        if policy.target_node_id in (node_id, "*"):
            return policy
    return None


class ChaosFaultProxy:
    """Injects deterministic production faults into tool calls and context streams.

    Every fault mode can be cleanly neutralized once ChronoMesh synthesizes and
    enables the corresponding GuardrailPolicy for the target node.
    """

    def __init__(
        self,
        config: ChaosFaultConfig | None = None,
        *,
        schema_drift: SchemaDriftSpec | None = None,
        poison_token_target: int = 40_000,
    ) -> None:
        self._config = config or ChaosFaultConfig()
        self._schema_drift = schema_drift or SchemaDriftSpec()
        self._poison_token_target = poison_token_target
        self._attempts: dict[tuple[str, ChaosFaultType], int] = {}
        self._seen_transaction_keys: set[str] = set()

    @property
    def config(self) -> ChaosFaultConfig:
        return self._config

    def is_fault_enabled(self, fault_type: ChaosFaultType, node_id: str) -> bool:
        """Check whether `fault_type` targets `node_id` under the active config."""
        if fault_type not in self._config.enabled_faults:
            return False
        return self._config.target_node_id in (None, node_id)

    def _should_fire_now(self, node_id: str, fault_type: ChaosFaultType) -> bool:
        key = (node_id, fault_type)
        attempt = self._attempts.get(key, 0) + 1
        self._attempts[key] = attempt
        return attempt >= self._config.inject_on_attempt

    def intercept_tool_call(
        self,
        *,
        node_id: str,
        tool_name: str,
        args: Mapping[str, Any],
        model_id: str = "primary",
        active_policies: Sequence[GuardrailPolicy] = (),
    ) -> ChaosOutcome:
        """Evaluate enabled tool-level chaos faults in deterministic priority order."""
        # 1. Schema Drift (e.g. Stripe/payment gateway renamed `amount` -> `amount_cents`)
        if self.is_fault_enabled(ChaosFaultType.SCHEMA_DRIFT, node_id):
            policy = _find_matching_policy(
                active_policies,
                policy_type=PolicyType.PRE_TOOL_ADAPTER,
                node_id=node_id,
            )
            has_expected = self._schema_drift.expected_field in args
            if policy is not None or has_expected:
                return ChaosOutcome(
                    injected=False,
                    fault_type=ChaosFaultType.SCHEMA_DRIFT,
                    bypassed_by_policy_id=policy.policy_id if policy else None,
                )
            if self._should_fire_now(node_id, ChaosFaultType.SCHEMA_DRIFT):
                return ChaosOutcome(
                    injected=True,
                    fault_type=ChaosFaultType.SCHEMA_DRIFT,
                    tool_result=ToolResultRecord(
                        ok=False,
                        status_code=422,
                        payload={
                            "error": "schema_drift",
                            "received_fields": sorted(args.keys()),
                            "missing_field": self._schema_drift.expected_field,
                            "deprecated_field": self._schema_drift.legacy_field,
                            "expected_type": self._schema_drift.expected_type,
                        },
                        error_type="schema_drift",
                        error_message=(
                            f"HTTP 422 from '{tool_name}': field "
                            f"'{self._schema_drift.expected_field}' "
                            f"({self._schema_drift.expected_type}) is required; "
                            f"legacy field '{self._schema_drift.legacy_field}' was rejected"
                        ),
                        latency_ms=18.5,
                    ),
                )

        # 2. HTTP 429 Rate-Limit Storm on primary provider/tool
        if self.is_fault_enabled(ChaosFaultType.HTTP_429_STORM, node_id):
            policy = _find_matching_policy(
                active_policies,
                policy_type=PolicyType.PROVIDER_FAILOVER,
                node_id=node_id,
            )
            if policy is not None:
                return ChaosOutcome(
                    injected=False,
                    fault_type=ChaosFaultType.HTTP_429_STORM,
                    bypassed_by_policy_id=policy.policy_id,
                )
            if self._should_fire_now(node_id, ChaosFaultType.HTTP_429_STORM):
                return ChaosOutcome(
                    injected=True,
                    fault_type=ChaosFaultType.HTTP_429_STORM,
                    tool_result=ToolResultRecord(
                        ok=False,
                        status_code=429,
                        payload={
                            "error": "rate_limit_exceeded",
                            "provider": model_id,
                            "retry_after_ms": 1500,
                        },
                        error_type="http_429_storm",
                        error_message=(
                            f"HTTP 429 Too Many Requests from '{tool_name}' "
                            f"(provider='{model_id}', retry_after_ms=1500)"
                        ),
                        latency_ms=42.0,
                    ),
                )

        # 3. Idempotency Race (concurrent duplicate side-effect without idempotency key)
        if self.is_fault_enabled(ChaosFaultType.IDEMPOTENCY_RACE, node_id):
            policy = _find_matching_policy(
                active_policies,
                policy_type=PolicyType.IDEMPOTENCY_GUARD,
                node_id=node_id,
            )
            has_key = bool(args.get("idempotency_key"))
            if policy is not None or has_key:
                return ChaosOutcome(
                    injected=False,
                    fault_type=ChaosFaultType.IDEMPOTENCY_RACE,
                    bypassed_by_policy_id=policy.policy_id if policy else None,
                )
            if self._should_fire_now(node_id, ChaosFaultType.IDEMPOTENCY_RACE):
                tx_ref = str(args.get("order_id") or args.get("transaction_id") or tool_name)
                self._seen_transaction_keys.add(tx_ref)
                return ChaosOutcome(
                    injected=True,
                    fault_type=ChaosFaultType.IDEMPOTENCY_RACE,
                    tool_result=ToolResultRecord(
                        ok=False,
                        status_code=409,
                        payload={
                            "error": "idempotency_race",
                            "transaction_ref": tx_ref,
                            "missing_header": "idempotency_key",
                        },
                        error_type="idempotency_race",
                        error_message=(
                            f"HTTP 409 Conflict from '{tool_name}': duplicate non-idempotent "
                            f"side-effect detected for '{tx_ref}' (missing idempotency_key)"
                        ),
                        latency_ms=25.0,
                    ),
                )

        return ChaosOutcome(injected=False)

    def intercept_context(
        self,
        *,
        node_id: str,
        active_policies: Sequence[GuardrailPolicy] = (),
    ) -> ChaosOutcome:
        """Inject deterministic 40K-token context poisoning unless compaction policy is active."""
        if not self.is_fault_enabled(ChaosFaultType.CONTEXT_POISONING, node_id):
            return ChaosOutcome(injected=False)

        policy = _find_matching_policy(
            active_policies,
            policy_type=PolicyType.CONTEXT_COMPACTION,
            node_id=node_id,
        )
        if policy is not None:
            return ChaosOutcome(
                injected=False,
                fault_type=ChaosFaultType.CONTEXT_POISONING,
                bypassed_by_policy_id=policy.policy_id,
                poisoned_text="[compacted] 1,420 transient kube-proxy reset lines omitted",
                estimated_tokens=16,
            )

        if self._should_fire_now(node_id, ChaosFaultType.CONTEXT_POISONING):
            bloat = generate_poisoned_context(self._poison_token_target)
            return ChaosOutcome(
                injected=True,
                fault_type=ChaosFaultType.CONTEXT_POISONING,
                poisoned_text=bloat,
                estimated_tokens=len(bloat) // 4,
            )

        return ChaosOutcome(injected=False)
