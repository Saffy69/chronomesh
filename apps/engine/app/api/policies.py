"""Guardrail policy registry, live toggle, and regression fixture export endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.core.events import EventBus
from app.core.healer import SelfHealingCoordinator
from app.core.regression import RegressionFixtureExporter
from app.core.safeguards import require_mutation_rate_limit
from app.core.synthesizer import diff_policies, policy_to_yaml
from app.schemas.api import (
    PolicyResponse,
    PolicyToggleRequest,
    RegressionExportResponse,
)
from app.schemas.common import StreamEventType
from app.schemas.healing import GuardrailPolicy

router = APIRouter(prefix="/api/v1/policies", tags=["policies"])


def _to_policy_response(policy: GuardrailPolicy) -> PolicyResponse:
    yaml_text = policy_to_yaml(policy)
    unified_diff = diff_policies(None, policy).unified_diff
    return PolicyResponse(
        policy=policy,
        yaml=yaml_text,
        unified_diff=unified_diff,
    )


@router.get("", response_model=list[PolicyResponse])
async def list_policies(
    request: Request,
    scenario_id: str | None = Query(default=None),
    enabled_only: bool = Query(default=False),
) -> list[PolicyResponse]:
    """List synthesized guardrail policies with rendered YAML and diff metadata."""
    coordinator: SelfHealingCoordinator = request.app.state.coordinator
    policies = await coordinator.policy_registry.list_policies(
        scenario_id=scenario_id,
        enabled_only=enabled_only,
    )
    return [_to_policy_response(policy) for policy in policies]


@router.get("/{policy_id}", response_model=PolicyResponse)
async def get_policy(policy_id: str, request: Request) -> PolicyResponse:
    """Return a single guardrail policy with its rendered YAML representation."""
    coordinator: SelfHealingCoordinator = request.app.state.coordinator
    policy = await coordinator.policy_registry.get_policy(policy_id)
    if policy is None:
        raise HTTPException(status_code=404, detail=f"Policy '{policy_id}' not found")
    return _to_policy_response(policy)


@router.patch(
    "/{policy_id}",
    response_model=PolicyResponse,
    dependencies=[Depends(require_mutation_rate_limit)],
)
async def toggle_policy(
    policy_id: str,
    body: PolicyToggleRequest,
    request: Request,
) -> PolicyResponse:
    """Enable or disable a guardrail policy live at runtime without restarting."""
    coordinator: SelfHealingCoordinator = request.app.state.coordinator
    event_bus: EventBus = request.app.state.event_bus
    try:
        updated = await coordinator.policy_registry.toggle_policy(policy_id, body.enabled)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    response = _to_policy_response(updated)
    if updated.source_run_id is not None:
        event_bus.emit(
            run_id=updated.source_run_id,
            event_type=StreamEventType.POLICY_PATCHED,
            branch_id="main",
            payload={
                "policy_id": updated.policy_id,
                "version": updated.version,
                "policy_type": updated.policy_type.value,
                "target_node_id": updated.target_node_id,
                "name": updated.name,
                "enabled": updated.enabled,
                "yaml": response.yaml,
                "unified_diff": response.unified_diff,
            },
        )
    return response


@router.get("/{policy_id}/regression", response_model=RegressionExportResponse)
async def export_policy_regression(
    policy_id: str,
    request: Request,
) -> RegressionExportResponse:
    """Export the incident JSON fixture and standalone runnable pytest suite for a policy."""
    coordinator: SelfHealingCoordinator = request.app.state.coordinator
    policy = await coordinator.policy_registry.get_policy(policy_id)
    if policy is None:
        raise HTTPException(status_code=404, detail=f"Policy '{policy_id}' not found")

    exporter = RegressionFixtureExporter()
    return RegressionExportResponse(
        policy_id=policy.policy_id,
        version=policy.version,
        scenario_id=policy.scenario_id,
        target_node_id=policy.target_node_id,
        fixture=dict(policy.regression_fixture),
        pytest_code=exporter.to_pytest_code(policy),
    )
