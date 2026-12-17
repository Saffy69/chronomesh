"""Scenario discovery and `@mesh.node` SDK source inspection endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.scenarios import get_scenario, list_scenarios
from app.scenarios.base import ScenarioDefinition
from app.schemas.api import ScenarioNodeSummary, ScenarioSourceResponse, ScenarioSummary

router = APIRouter(prefix="/api/v1/scenarios", tags=["scenarios"])


def _to_summary(definition: ScenarioDefinition) -> ScenarioSummary:
    workflow = definition.build_workflow(None)
    nodes = [
        ScenarioNodeSummary(
            node_id=spec.node_id,
            label=spec.label,
            agent_role=spec.agent_role,
            default_model_id=spec.model_id,
        )
        for spec in workflow.nodes
    ]
    return ScenarioSummary(
        scenario_id=definition.scenario_id,
        name=definition.name,
        description=definition.description,
        category=definition.category,
        default_faults=list(definition.default_faults),
        supported_faults=list(definition.supported_faults),
        nodes=nodes,
        default_initial_memory=dict(definition.default_initial_memory),
    )


@router.get("", response_model=list[ScenarioSummary])
async def get_scenarios() -> list[ScenarioSummary]:
    """List all registered ChronoMesh multi-agent scenarios with default faults and nodes."""
    return [_to_summary(definition) for definition in list_scenarios()]


@router.get("/{scenario_id}/source", response_model=ScenarioSourceResponse)
async def get_scenario_source(scenario_id: str) -> ScenarioSourceResponse:
    """Return the real `@mesh.node` Python SDK source code for a scenario."""
    try:
        definition = get_scenario(scenario_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return ScenarioSourceResponse(
        scenario_id=definition.scenario_id,
        name=definition.name,
        source_file=definition.source_file.name,
        source_code=definition.read_source_code(),
    )
