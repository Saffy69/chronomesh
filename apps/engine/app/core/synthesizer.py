"""Guardrail Policy Synthesizer and versioned Policy Registry.

Converts a winning counterfactual branch's declarative StrategyPatch into a
versioned, inspectable GuardrailPolicy persisted in SQLite/Postgres with
deterministic YAML rendering and unified diff output for the Inspector UI.
"""

from __future__ import annotations

import difflib
from dataclasses import dataclass, field
from typing import Any

import yaml

from app.core.events import EventBus
from app.core.oracle import OracleVerdict
from app.core.triage import RewindPlan
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.schemas.common import StreamEventType
from app.schemas.healing import GuardrailPolicy


def policy_to_yaml(policy: GuardrailPolicy) -> str:
    """Serialize a GuardrailPolicy's declarative contract into stable YAML."""
    document: dict[str, Any] = {
        "policy_id": policy.policy_id,
        "version": policy.version,
        "scenario_id": policy.scenario_id,
        "target_node_id": policy.target_node_id,
        "policy_type": policy.policy_type.value,
        "name": policy.name,
        "description": policy.description,
        "enabled": policy.enabled,
        "source_run_id": policy.source_run_id,
        "source_breaker_reason": (
            policy.source_breaker_reason.value if policy.source_breaker_reason is not None else None
        ),
        "rule_spec": policy.rule_spec,
    }
    return yaml.safe_dump(document, sort_keys=True, allow_unicode=False)


@dataclass(frozen=True, slots=True)
class PolicyDiff:
    """Structured YAML and rule_spec diff between policy versions."""

    policy_id: str
    previous_version: int | None
    new_version: int
    before_yaml: str
    after_yaml: str
    unified_diff: str
    added_keys: list[str] = field(default_factory=list)
    changed_keys: list[str] = field(default_factory=list)
    removed_keys: list[str] = field(default_factory=list)


def diff_policies(
    previous: GuardrailPolicy | None,
    current: GuardrailPolicy,
) -> PolicyDiff:
    """Compute a unified YAML diff and rule_spec key delta for the Inspector UI."""
    before_yaml = policy_to_yaml(previous) if previous is not None else ""
    after_yaml = policy_to_yaml(current)

    from_label = (
        f"{previous.policy_id}@v{previous.version}" if previous is not None else "/dev/null"
    )
    to_label = f"{current.policy_id}@v{current.version}"
    diff_lines = list(
        difflib.unified_diff(
            before_yaml.splitlines(),
            after_yaml.splitlines(),
            fromfile=from_label,
            tofile=to_label,
            lineterm="",
        )
    )

    prev_spec = previous.rule_spec if previous is not None else {}
    curr_spec = current.rule_spec
    added = sorted(k for k in curr_spec if k not in prev_spec)
    removed = sorted(k for k in prev_spec if k not in curr_spec)
    changed = sorted(k for k in curr_spec if k in prev_spec and prev_spec[k] != curr_spec[k])

    return PolicyDiff(
        policy_id=current.policy_id,
        previous_version=previous.version if previous is not None else None,
        new_version=current.version,
        before_yaml=before_yaml,
        after_yaml=after_yaml,
        unified_diff="\n".join(diff_lines),
        added_keys=added,
        changed_keys=changed,
        removed_keys=removed,
    )


@dataclass(frozen=True, slots=True)
class SynthesizedPolicyResult:
    """Persisted policy together with its rendered YAML and diff against any prior version."""

    policy: GuardrailPolicy
    previous_policy: GuardrailPolicy | None
    yaml_text: str
    diff: PolicyDiff


class PolicyRegistry:
    """Read/write registry for versioned runtime guardrail policies."""

    def __init__(
        self,
        db: DatabaseManager,
        *,
        event_bus: EventBus | None = None,
    ) -> None:
        self._db = db
        self._event_bus = event_bus

    async def list_policies(
        self,
        *,
        scenario_id: str | None = None,
        enabled_only: bool = False,
    ) -> list[GuardrailPolicy]:
        """Return persisted policies filtered by scenario and enabled state."""
        async with self._db.session() as session:
            return await ControlPlaneRepository(session).list_policies(
                scenario_id=scenario_id,
                enabled_only=enabled_only,
            )

    async def get_policy(self, policy_id: str) -> GuardrailPolicy | None:
        """Look up a single policy by ID."""
        policies = await self.list_policies()
        for policy in policies:
            if policy.policy_id == policy_id:
                return policy
        return None

    async def toggle_policy(self, policy_id: str, enabled: bool) -> GuardrailPolicy:
        """Enable or disable a guardrail policy live at runtime."""
        async with self._db.session() as session:
            return await ControlPlaneRepository(session).set_policy_enabled(policy_id, enabled)

    async def upsert_versioned(
        self,
        candidate: GuardrailPolicy,
        *,
        run_id: str | None = None,
        branch_id: str = "main",
        snapshot_id: str | None = None,
    ) -> SynthesizedPolicyResult:
        """Persist `candidate`, bumping version if a matching scope policy already exists."""
        async with self._db.session() as session:
            repo = ControlPlaneRepository(session)
            existing_list = await repo.list_policies(scenario_id=candidate.scenario_id)
            previous: GuardrailPolicy | None = None
            for existing in existing_list:
                if (
                    existing.target_node_id == candidate.target_node_id
                    and existing.policy_type == candidate.policy_type
                ):
                    previous = existing
                    break

            if previous is not None:
                persisted_policy = candidate.model_copy(
                    update={
                        "policy_id": previous.policy_id,
                        "version": previous.version + 1,
                        "enabled": True,
                    }
                )
            else:
                persisted_policy = candidate

            await repo.upsert_policy(persisted_policy)

        yaml_text = policy_to_yaml(persisted_policy)
        policy_diff = diff_policies(previous, persisted_policy)

        if self._event_bus is not None and run_id is not None:
            self._event_bus.emit(
                run_id=run_id,
                event_type=StreamEventType.POLICY_PATCHED,
                branch_id=branch_id,
                snapshot_id=snapshot_id,
                payload={
                    "policy_id": persisted_policy.policy_id,
                    "version": persisted_policy.version,
                    "policy_type": persisted_policy.policy_type.value,
                    "target_node_id": persisted_policy.target_node_id,
                    "name": persisted_policy.name,
                    "enabled": persisted_policy.enabled,
                    "yaml": yaml_text,
                    "unified_diff": policy_diff.unified_diff,
                },
            )

        return SynthesizedPolicyResult(
            policy=persisted_policy,
            previous_policy=previous,
            yaml_text=yaml_text,
            diff=policy_diff,
        )


class PolicySynthesizer:
    """Synthesizes and hot-patches a structured GuardrailPolicy from an Oracle verdict."""

    def __init__(
        self,
        registry: PolicyRegistry,
    ) -> None:
        self._registry = registry

    async def synthesize_from_verdict(
        self,
        *,
        scenario_id: str,
        rewind_plan: RewindPlan,
        verdict: OracleVerdict,
        regression_fixture: dict[str, Any] | None = None,
    ) -> SynthesizedPolicyResult | None:
        """Promote the winning branch's candidate policy into the live PolicyRegistry."""
        winner = verdict.winner
        if winner is None or winner.patch.candidate_policy is None:
            return None

        event = rewind_plan.breaker_event
        candidate = winner.patch.candidate_policy.model_copy(
            update={
                "scenario_id": scenario_id,
                "source_run_id": event.run_id,
                "source_breaker_reason": event.reason,
                "regression_fixture": dict(regression_fixture or {}),
            }
        )
        return await self._registry.upsert_versioned(
            candidate,
            run_id=event.run_id,
            branch_id=winner.branch.branch_id,
            snapshot_id=winner.branch.resulting_snapshot_id,
        )
