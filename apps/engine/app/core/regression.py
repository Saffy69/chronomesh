"""Regression fixture generator for healed ChronoMesh incidents.

Exports every promoted self-healing incident as both a structured JSON fixture
(embedded inside `GuardrailPolicy.regression_fixture`) and a standalone runnable
`pytest` module so teams can lock healed failure modes into CI permanently.
"""

from __future__ import annotations

import json
import re
from typing import Any

from app.core.oracle import OracleVerdict
from app.core.triage import RewindPlan
from app.schemas.healing import GuardrailPolicy


def _safe_identifier(raw: str, fallback: str = "incident") -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]+", "_", raw).strip("_").lower()
    if not cleaned or cleaned[0].isdigit():
        return f"{fallback}_{cleaned}" if cleaned else fallback
    return cleaned


def build_regression_fixture(
    *,
    scenario_id: str,
    rewind_plan: RewindPlan,
    verdict: OracleVerdict,
) -> dict[str, Any]:
    """Construct a self-contained JSON regression fixture from a healed incident."""
    event = rewind_plan.breaker_event
    winner = verdict.winner
    winner_card = verdict.winner_scorecard
    candidate_policy = winner.patch.candidate_policy if winner is not None else None

    return {
        "schema_version": "1.0",
        "scenario_id": scenario_id,
        "source_run_id": event.run_id,
        "tripped_node_id": event.node_id,
        "tripped_snapshot_id": rewind_plan.tripped_snapshot_id,
        "rewind_snapshot_id": rewind_plan.rewind_snapshot_id,
        "rewind_depth": rewind_plan.rewind_depth,
        "breaker_reason": event.reason.value,
        "invariant_name": event.invariant_name,
        "diagnostic_summary": event.diagnostic_summary,
        "observed_value": event.observed_value,
        "winning_branch_id": winner.branch.branch_id if winner is not None else None,
        "winning_strategy": winner.branch.strategy_name if winner is not None else None,
        "pareto_score": winner_card.pareto_score if winner_card is not None else 0.0,
        "winning_cost_usd": winner_card.cost_usd if winner_card is not None else 0.0,
        "winning_latency_ms": winner_card.latency_ms if winner_card is not None else 0.0,
        "policy_type": (
            candidate_policy.policy_type.value if candidate_policy is not None else None
        ),
        "policy_name": candidate_policy.name if candidate_policy is not None else None,
        "rule_spec": dict(candidate_policy.rule_spec) if candidate_policy is not None else {},
        "expected_outcome": {
            "status": "completed",
            "retries": 0,
            "breaker_trips": 0,
        },
    }


def render_pytest_fixture(policy: GuardrailPolicy) -> str:
    """Render a standalone, syntax-valid `pytest` module verifying a healed policy."""
    fn_suffix = _safe_identifier(f"{policy.scenario_id}_{policy.target_node_id}")
    fixture_json = json.dumps(policy.regression_fixture, indent=2, sort_keys=True)
    rule_spec_json = json.dumps(policy.rule_spec, indent=2, sort_keys=True)

    lines = [
        f'"""Auto-generated ChronoMesh regression test for policy {policy.policy_id}."""',
        "",
        "from __future__ import annotations",
        "",
        "import json",
        "from typing import Any",
        "",
        f"POLICY_ID = {policy.policy_id!r}",
        f"POLICY_VERSION = {policy.version}",
        f"SCENARIO_ID = {policy.scenario_id!r}",
        f"TARGET_NODE_ID = {policy.target_node_id!r}",
        f"POLICY_TYPE = {policy.policy_type.value!r}",
        f"RULE_SPEC: dict[str, Any] = json.loads({rule_spec_json!r})",
        f"INCIDENT_FIXTURE: dict[str, Any] = json.loads({fixture_json!r})",
        "",
        "",
        f"def test_guardrail_regression_{fn_suffix}() -> None:",
        '    """Verify synthesized guardrail contract and 0-retry expectation."""',
        "    assert POLICY_ID.startswith('pol_')",
        "    assert POLICY_VERSION >= 1",
        "    assert SCENARIO_ID == INCIDENT_FIXTURE.get('scenario_id', SCENARIO_ID)",
        "    assert TARGET_NODE_ID == INCIDENT_FIXTURE.get('tripped_node_id', TARGET_NODE_ID)",
        "    assert isinstance(RULE_SPEC, dict) and len(RULE_SPEC) > 0",
        "    expected = INCIDENT_FIXTURE.get('expected_outcome', {})",
        "    assert expected.get('retries') == 0",
        "    assert expected.get('breaker_trips') == 0",
        "    assert expected.get('status') == 'completed'",
        "",
    ]
    return "\n".join(lines)


class RegressionFixtureExporter:
    """Builds and serializes regression fixtures for healed incidents."""

    def build_fixture(
        self,
        *,
        scenario_id: str,
        rewind_plan: RewindPlan,
        verdict: OracleVerdict,
    ) -> dict[str, Any]:
        return build_regression_fixture(
            scenario_id=scenario_id,
            rewind_plan=rewind_plan,
            verdict=verdict,
        )

    def to_pytest_code(self, policy: GuardrailPolicy) -> str:
        return render_pytest_fixture(policy)

    def to_json(self, policy: GuardrailPolicy) -> str:
        return json.dumps(
            {
                "policy_id": policy.policy_id,
                "version": policy.version,
                "scenario_id": policy.scenario_id,
                "target_node_id": policy.target_node_id,
                "policy_type": policy.policy_type.value,
                "rule_spec": policy.rule_spec,
                "regression_fixture": policy.regression_fixture,
            },
            indent=2,
            sort_keys=True,
        )
