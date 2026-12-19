"""Scenario #2: SRE Incident Triage Swarm built with ChronoMesh @mesh.node checkpoints.

Demonstrates autonomous self-healing under:
  - HTTP_429_STORM: primary LLM/diagnostics provider rate-limits requests -> Strategy B
    (`ModelAndProviderFailover`) fails over to a healthy secondary model.
  - CONTEXT_POISONING: noisy 40K-token kube-proxy log flood blows the context ceiling ->
    Strategy C (`ContextSurgeon`) compacts context and hot-patches `CONTEXT_COMPACTION`.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.core.breaker import (
    BudgetCeiling,
    CircuitBreaker,
    InvariantResult,
    ToolSchemaContract,
)
from app.core.chaos import ChaosFaultProxy
from app.core.dag_runner import NodeContext, NodeOutput
from app.core.events import EventBus
from app.core.oracle import DeterministicOracle
from app.scenarios.base import ScenarioDefinition, find_active_policy
from app.schemas.common import ChaosFaultType, PolicyType, ToolCallRecord, ToolResultRecord
from app.schemas.snapshot import StateSnapshot
from app.sdk.decorators import ChronoMeshWorkflow

SCENARIO_ID = "sre_triage"

_SIGNAL_LOG_EXCERPT = (
    "2026-12-17T08:14:52.104Z ERROR [k8s/checkout-api-7f9b] "
    "container=api reason=OOMKilled exit_code=137 memory_usage=512Mi/512Mi "
    "release=v2.14.8 worker_pool=checkout_cache"
)


class DiagnosisArgsPayload(BaseModel):
    """Input payload for the incident root-cause diagnostics call."""

    model_config = ConfigDict(extra="allow")

    incident_id: str = Field(min_length=3)
    service: str = Field(min_length=2)
    log_summary: str = Field(min_length=8)


class DiagnosisResultPayload(BaseModel):
    """Structured root-cause diagnosis validated by the Deterministic Oracle."""

    incident_id: str = Field(min_length=3)
    root_cause: str = Field(min_length=5)
    offending_release: str = Field(min_length=2)
    confidence: float = Field(ge=0.7, le=1.0)
    model_used: str = Field(min_length=2)


def build_sre_triage_workflow(
    chaos: ChaosFaultProxy | None = None,
) -> ChronoMeshWorkflow:
    """Construct the 4-node SRE Incident Triage Swarm using @mesh.node decorators."""
    proxy = chaos or ChaosFaultProxy(poison_token_target=40_000)
    mesh = ChronoMeshWorkflow(
        name="SRE Incident Triage Swarm",
        scenario_id=SCENARIO_ID,
        description=(
            "Production incident response swarm that ingests PagerDuty alerts, collects "
            "cluster logs, diagnoses root causes, and drafts safe rollback runbooks."
        ),
        default_model_id="gemini-2.5-flash",
    )

    @mesh.node("ingest_alerts", role="Alert Triage Agent")
    async def ingest_alerts(ctx: NodeContext) -> NodeOutput:
        incident_id = str(ctx.memory_state.get("incident_id", "INC-48291"))
        service = str(ctx.memory_state.get("service", "checkout-api"))
        cluster = str(ctx.memory_state.get("cluster", "prod-us-east-1"))
        severity = str(ctx.memory_state.get("severity", "SEV-1"))
        symptom = str(
            ctx.memory_state.get("symptom", "5xx error spike > 14% after release v2.14.8")
        )

        ctx.record_usage(input_tokens=160, output_tokens=58, latency_ms=21.0)
        return NodeOutput(
            memory_updates={
                "incident_id": incident_id,
                "service": service,
                "cluster": cluster,
                "severity": severity,
                "symptom": symptom,
                "alert_acknowledged": True,
            },
            messages_append=[
                {
                    "role": "assistant",
                    "content": (
                        f"Acknowledged {severity} incident {incident_id} on "
                        f"{service} ({cluster}): {symptom}"
                    ),
                }
            ],
        )

    @mesh.node("fetch_cluster_logs", role="Log Collector Agent")
    async def fetch_cluster_logs(ctx: NodeContext) -> NodeOutput:
        service = str(ctx.memory_state["service"])
        cluster = str(ctx.memory_state["cluster"])

        context_outcome = proxy.intercept_context(
            node_id=ctx.node_id,
            active_policies=ctx.active_policies,
        )

        if context_outcome.injected and context_outcome.poisoned_text is not None:
            poisoned_bundle = f"{context_outcome.poisoned_text}\n{_SIGNAL_LOG_EXCERPT}"
            ctx.record_usage(
                input_tokens=max(40_000, context_outcome.estimated_tokens),
                output_tokens=1_200,
                latency_ms=1180.0,
                retries=1,
            )
            return NodeOutput(
                memory_updates={
                    "cluster_logs": poisoned_bundle,
                    "log_tokens_observed": max(40_000, context_outcome.estimated_tokens),
                    "context_compacted": False,
                },
                tool_call=ToolCallRecord(
                    tool_name="k8s_fetch_pod_logs",
                    raw_args={"service": service, "cluster": cluster, "tail_lines": 25000},
                    normalized_args={"service": service, "cluster": cluster, "tail_lines": 25000},
                ),
                tool_result=ToolResultRecord(
                    ok=True,
                    status_code=200,
                    payload={
                        "service": service,
                        "cluster": cluster,
                        "line_count": poisoned_bundle.count("\n") + 1,
                        "estimated_tokens": max(40_000, context_outcome.estimated_tokens),
                    },
                    latency_ms=145.0,
                ),
                messages_append=[
                    {
                        "role": "assistant",
                        "content": poisoned_bundle,
                    }
                ],
            )

        compact_note = context_outcome.poisoned_text or "[clean log stream]"
        log_summary = f"{compact_note}\n{_SIGNAL_LOG_EXCERPT}"
        ctx.record_usage(input_tokens=290, output_tokens=88, latency_ms=34.0, retries=0)
        return NodeOutput(
            memory_updates={
                "cluster_logs": log_summary,
                "log_tokens_observed": max(32, context_outcome.estimated_tokens),
                "context_compacted": context_outcome.bypassed_by_policy_id is not None,
            },
            tool_call=ToolCallRecord(
                tool_name="k8s_fetch_pod_logs",
                raw_args={"service": service, "cluster": cluster, "filter": "ERROR|OOMKilled"},
                normalized_args={
                    "service": service,
                    "cluster": cluster,
                    "filter": "ERROR|OOMKilled",
                },
            ),
            tool_result=ToolResultRecord(
                ok=True,
                status_code=200,
                payload={
                    "service": service,
                    "cluster": cluster,
                    "line_count": 2,
                    "signal_excerpt": _SIGNAL_LOG_EXCERPT,
                },
                latency_ms=19.2,
            ),
            messages_append=[
                {
                    "role": "assistant",
                    "content": f"Collected high-signal error logs for {service}: {log_summary}",
                }
            ],
        )

    @mesh.node("root_cause_diagnosis", role="Root Cause Diagnostician")
    async def root_cause_diagnosis(ctx: NodeContext) -> NodeOutput:
        incident_id = str(ctx.memory_state["incident_id"])
        service = str(ctx.memory_state["service"])
        log_summary = str(ctx.memory_state.get("cluster_logs", _SIGNAL_LOG_EXCERPT))[:600]

        failover_policy = find_active_policy(ctx, PolicyType.PROVIDER_FAILOVER)
        effective_model = ctx.model_id
        if failover_policy is not None:
            to_model = failover_policy.rule_spec.get("to_model")
            if isinstance(to_model, str) and to_model:
                effective_model = to_model

        diag_args: dict[str, Any] = {
            "incident_id": incident_id,
            "service": service,
            "log_summary": log_summary,
            "model_id": effective_model,
        }

        chaos_outcome = proxy.intercept_tool_call(
            node_id=ctx.node_id,
            tool_name="incident_llm_diagnose",
            args=diag_args,
            model_id=effective_model,
            active_policies=ctx.active_policies,
        )

        tool_call = ToolCallRecord(
            tool_name="incident_llm_diagnose",
            raw_args=dict(diag_args),
            normalized_args=dict(diag_args),
        )

        if chaos_outcome.injected and chaos_outcome.tool_result is not None:
            ctx.record_usage(
                input_tokens=18_500,
                output_tokens=2_900,
                latency_ms=1420.0,
                retries=3,
            )
            return NodeOutput(
                memory_updates={"diagnosis_status": "rate_limited"},
                tool_call=tool_call,
                tool_result=chaos_outcome.tool_result,
                messages_append=[
                    {
                        "role": "assistant",
                        "content": (
                            f"Diagnosis provider throttled on {effective_model}: "
                            f"{chaos_outcome.tool_result.error_message}"
                        ),
                    }
                ],
            )

        llm_resp = await ctx.complete_llm(
            system_instruction=(
                "You are an SRE incident diagnostician. In one concise sentence, identify the "
                "root cause and offending release from the pod error logs."
            ),
            prompt=(
                f"Incident: {incident_id}, Service: {service}.\nLogs:\n{log_summary}"
            ),
            model_id=effective_model,
            max_output_tokens=120,
            metadata={"scenario_id": SCENARIO_ID, "node_id": "root_cause_diagnosis"},
        )
        if llm_resp is None:
            ctx.record_usage(input_tokens=340, output_tokens=115, latency_ms=48.0, retries=0)
        diag_summary = (
            llm_resp.content.strip()
            if (
                llm_resp is not None
                and not llm_resp.used_deterministic_fixture
                and llm_resp.content.strip()
            )
            else (
                f"Root cause confirmed via {effective_model}: "
                f"OOMKilled in release v2.14.8 (confidence 0.94)."
            )
        )
        diagnosis_payload: dict[str, Any] = {
            "incident_id": incident_id,
            "root_cause": "memory_leak_oom_kill_in_checkout_cache",
            "offending_release": "v2.14.8",
            "confidence": 0.94,
            "model_used": llm_resp.model_id if llm_resp is not None else effective_model,
            "llm_provider": ctx.llm_provider,
            "execution_mode": ctx.execution_mode,
            "analysis": diag_summary,
        }
        return NodeOutput(
            memory_updates={
                "diagnosis_status": "confirmed",
                "root_cause": diagnosis_payload["root_cause"],
                "offending_release": diagnosis_payload["offending_release"],
                "diagnosis_model": diagnosis_payload["model_used"],
                "diagnosis_summary": diag_summary,
            },
            tool_call=tool_call,
            tool_result=ToolResultRecord(
                ok=True,
                status_code=200,
                payload=diagnosis_payload,
                latency_ms=llm_resp.latency_ms if llm_resp is not None else 34.0,
            ),
            messages_append=[
                {
                    "role": "assistant",
                    "content": diag_summary,
                }
            ],
        )

    @mesh.node("draft_remediation", role="Remediation Planner")
    async def draft_remediation(ctx: NodeContext) -> NodeOutput:
        incident_id = str(ctx.memory_state["incident_id"])
        service = str(ctx.memory_state["service"])
        cluster = str(ctx.memory_state["cluster"])
        release = str(ctx.memory_state.get("offending_release", "v2.14.8"))

        runbook_command = f"kubectl rollout undo deployment/{service} --context={cluster}"
        llm_resp = await ctx.complete_llm(
            system_instruction=(
                "You are an SRE remediation planner. Explain the rollback action in one short "
                "sentence including the exact kubectl command."
            ),
            prompt=(
                f"Incident: {incident_id}, Service: {service}, Cluster: {cluster}, "
                f"Offending release: {release}, Command: {runbook_command}"
            ),
            max_output_tokens=110,
            metadata={"scenario_id": SCENARIO_ID, "node_id": "draft_remediation"},
        )
        if llm_resp is None:
            ctx.record_usage(input_tokens=175, output_tokens=70, latency_ms=22.0)
        remediation_note = (
            llm_resp.content.strip()
            if (
                llm_resp is not None
                and not llm_resp.used_deterministic_fixture
                and llm_resp.content.strip()
            )
            else (
                f"Drafted rollback runbook for {incident_id} "
                f"(reverting {release}): `{runbook_command}`."
            )
        )
        return NodeOutput(
            memory_updates={
                "remediation_action": "rollback_deployment",
                "runbook_command": runbook_command,
                "remediation_ready": True,
                "remediation_summary": remediation_note,
            },
            messages_append=[
                {
                    "role": "assistant",
                    "content": remediation_note,
                }
            ],
        )

    return mesh


def _check_sre_diagnosis_invariant(snapshot: StateSnapshot) -> InvariantResult:
    """Verify root-cause diagnosis is grounded with a valid release and confidence >= 0.7."""
    if snapshot.tool_result is None or not snapshot.tool_result.ok:
        return InvariantResult(
            passed=False,
            invariant_name="sre_diagnosis_grounded",
            detail="Incident diagnosis tool did not succeed.",
            observed_value={"status_code": getattr(snapshot.tool_result, "status_code", None)},
            expected_contract={"ok": True, "confidence": ">= 0.7"},
        )

    payload = snapshot.tool_result.payload
    root_cause = payload.get("root_cause")
    confidence = payload.get("confidence", 0.0)
    if not isinstance(root_cause, str) or not root_cause.strip():
        return InvariantResult(
            passed=False,
            invariant_name="sre_diagnosis_grounded",
            detail="Diagnosis payload missing non-empty root_cause.",
            observed_value={"root_cause": root_cause},
            expected_contract={"root_cause": "non-empty string"},
        )
    if not isinstance(confidence, (int, float)) or float(confidence) < 0.7:
        return InvariantResult(
            passed=False,
            invariant_name="sre_diagnosis_grounded",
            detail=f"Diagnosis confidence ({confidence}) below required threshold 0.7.",
            observed_value={"confidence": confidence},
            expected_contract={"confidence": ">= 0.7"},
        )

    return InvariantResult(
        passed=True,
        invariant_name="sre_diagnosis_grounded",
        detail=f"Grounded diagnosis '{root_cause}' (confidence={confidence}).",
    )


def build_sre_triage_breaker() -> CircuitBreaker:
    """Build deterministic circuit breaker for the SRE Incident Triage Swarm."""
    return CircuitBreaker(
        tool_contracts={
            "incident_llm_diagnose": ToolSchemaContract(
                tool_name="incident_llm_diagnose",
                args_model=DiagnosisArgsPayload,
                result_model=DiagnosisResultPayload,
            ),
        },
        budget=BudgetCeiling(
            max_context_tokens=8_000,
            max_cost_usd=0.10,
            max_latency_ms=5_000.0,
        ),
        node_invariants={"root_cause_diagnosis": [_check_sre_diagnosis_invariant]},
    )


def build_sre_triage_oracle(event_bus: EventBus | None = None) -> DeterministicOracle:
    """Build deterministic verification oracle for the SRE Incident Triage Swarm."""
    return DeterministicOracle(
        tool_contracts={
            "incident_llm_diagnose": ToolSchemaContract(
                tool_name="incident_llm_diagnose",
                args_model=DiagnosisArgsPayload,
                result_model=DiagnosisResultPayload,
            ),
        },
        budget=BudgetCeiling(max_cost_usd=0.05, max_latency_ms=2_500.0),
        node_invariants={"root_cause_diagnosis": [_check_sre_diagnosis_invariant]},
        event_bus=event_bus,
    )


SRE_TRIAGE_SCENARIO = ScenarioDefinition(
    scenario_id=SCENARIO_ID,
    name="SRE Incident Triage Swarm",
    description=(
        "Autonomous incident response pipeline resilient to primary LLM HTTP 429 rate-limit "
        "storms and 40K-token poisoned Kubernetes log floods."
    ),
    category="SRE",
    default_faults=(ChaosFaultType.HTTP_429_STORM,),
    supported_faults=(
        ChaosFaultType.HTTP_429_STORM,
        ChaosFaultType.CONTEXT_POISONING,
    ),
    default_initial_memory={
        "incident_id": "INC-48291",
        "service": "checkout-api",
        "cluster": "prod-us-east-1",
        "severity": "SEV-1",
        "symptom": "5xx error spike > 14% after release v2.14.8",
    },
    default_initial_messages=(
        {
            "role": "user",
            "content": (
                "Triage SEV-1 incident INC-48291 on checkout-api (prod-us-east-1) "
                "and draft a safe rollback runbook."
            ),
        },
    ),
    source_file=Path(__file__).resolve(),
    build_workflow=build_sre_triage_workflow,
    build_breaker=build_sre_triage_breaker,
    build_oracle=build_sre_triage_oracle,
)
