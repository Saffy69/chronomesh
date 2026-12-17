"""Registry of built-in ChronoMesh enterprise multi-agent scenarios."""

from __future__ import annotations

from app.scenarios.base import ScenarioDefinition
from app.scenarios.finops_refund import FINOPS_REFUND_SCENARIO
from app.scenarios.sql_copilot import SQL_COPILOT_SCENARIO
from app.scenarios.sre_triage import SRE_TRIAGE_SCENARIO

_BUILT_IN_SCENARIOS: tuple[ScenarioDefinition, ...] = (
    FINOPS_REFUND_SCENARIO,
    SRE_TRIAGE_SCENARIO,
    SQL_COPILOT_SCENARIO,
)

_SCENARIO_MAP: dict[str, ScenarioDefinition] = {
    scenario.scenario_id: scenario for scenario in _BUILT_IN_SCENARIOS
}


def list_scenarios() -> list[ScenarioDefinition]:
    """Return all registered scenarios in canonical display order."""
    return list(_BUILT_IN_SCENARIOS)


def get_scenario(scenario_id: str) -> ScenarioDefinition:
    """Look up a registered scenario by ID or raise KeyError."""
    if scenario_id not in _SCENARIO_MAP:
        available = ", ".join(sorted(_SCENARIO_MAP))
        raise KeyError(f"Unknown scenario '{scenario_id}'. Available: {available}")
    return _SCENARIO_MAP[scenario_id]
