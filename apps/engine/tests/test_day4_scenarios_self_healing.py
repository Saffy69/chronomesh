"""Day 4 Phase 4: 2-run autonomous self-healing proof across all 3 enterprise scenarios."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

from app.core.chaos import ChaosFaultProxy
from app.core.events import EventBus
from app.core.healer import HealingRunResult, SelfHealingCoordinator
from app.db.session import DatabaseManager
from app.scenarios import get_scenario, list_scenarios
from app.schemas.common import ChaosFaultType, PolicyType, RunStatus
from app.schemas.healing import ChaosFaultConfig


def _run_total_cost(result: HealingRunResult) -> float:
    base = result.main_result.total_telemetry.cost_usd
    if (
        result.verdict is not None
        and result.verdict.winner is not None
        and result.verdict.winner.run_result is not None
    ):
        return round(base + result.verdict.winner.run_result.total_telemetry.cost_usd, 6)
    return base


def _run_total_latency(result: HealingRunResult) -> float:
    base = result.main_result.total_telemetry.latency_ms
    if (
        result.verdict is not None
        and result.verdict.winner is not None
        and result.verdict.winner.run_result is not None
    ):
        return round(base + result.verdict.winner.run_result.total_telemetry.latency_ms, 3)
    return base


async def _run_two_pass_proof(
    tmp_path: Path,
    *,
    scenario_id: str,
    faults: list[ChaosFaultType],
    expected_policy_type: PolicyType,
    expected_winner_strategy: str,
) -> tuple[HealingRunResult, HealingRunResult]:
    db = DatabaseManager(f"sqlite+aiosqlite:///{tmp_path / f'{scenario_id}.db'}")
    await db.init_db()
    bus = EventBus()
    coordinator = SelfHealingCoordinator(db, event_bus=bus)
    scenario = get_scenario(scenario_id)

    chaos_cfg = ChaosFaultConfig(enabled_faults=faults)

    try:
        # Run #1: fault triggers breaker -> rewind -> parallel forks -> oracle -> hot-patch policy.
        workflow_1 = scenario.build_workflow(ChaosFaultProxy(chaos_cfg))
        run_1 = await coordinator.execute_run(
            workflow_1,
            initial_memory=scenario.default_initial_memory,
            initial_messages=scenario.default_initial_messages,
            chaos_config=chaos_cfg,
            breaker=scenario.build_breaker(),
            oracle=scenario.build_oracle(bus),
        )

        assert run_1.status == RunStatus.COMPLETED
        assert run_1.healed is True
        assert run_1.escalated is False
        assert run_1.verdict is not None and run_1.verdict.winner is not None
        assert run_1.verdict.winner.branch.strategy_name == expected_winner_strategy
        assert run_1.synthesized_policy is not None
        assert run_1.synthesized_policy.policy.policy_type == expected_policy_type
        assert run_1.regression_pytest_code is not None
        ast.parse(run_1.regression_pytest_code)

        # Run #2: same fault config active, but hot-patched GuardrailPolicy neutralizes it live.
        workflow_2 = scenario.build_workflow(ChaosFaultProxy(chaos_cfg))
        run_2 = await coordinator.execute_run(
            workflow_2,
            initial_memory=scenario.default_initial_memory,
            initial_messages=scenario.default_initial_messages,
            chaos_config=chaos_cfg,
            breaker=scenario.build_breaker(),
            oracle=scenario.build_oracle(bus),
        )

        assert run_2.status == RunStatus.COMPLETED
        assert run_2.healed is False
        assert run_2.escalated is False
        assert run_2.main_result.breaker_events == []
        assert run_2.main_result.total_telemetry.retries == 0

        cost_1 = _run_total_cost(run_1)
        cost_2 = _run_total_cost(run_2)
        latency_1 = _run_total_latency(run_1)
        latency_2 = _run_total_latency(run_2)

        assert cost_1 > 0.0
        cost_reduction = (cost_1 - cost_2) / cost_1
        assert cost_reduction >= 0.80, (
            f"Expected >=80% cost reduction on Run #2, got {cost_reduction:.1%} "
            f"(run_1=${cost_1:.6f}, run_2=${cost_2:.6f})"
        )
        assert latency_2 < latency_1

        return run_1, run_2
    finally:
        await db.dispose()


def test_scenario_registry_exposes_three_sdk_workloads() -> None:
    scenarios = list_scenarios()
    assert [s.scenario_id for s in scenarios] == [
        "finops_refund",
        "sre_triage",
        "sql_copilot",
    ]
    for scenario in scenarios:
        source = scenario.read_source_code()
        assert "@mesh.node(" in source
        workflow = scenario.build_workflow(None)
        assert len(workflow.nodes) == 4


@pytest.mark.asyncio
async def test_finops_refund_heals_schema_drift_and_passes_rerun(tmp_path: Path) -> None:
    _run_1, run_2 = await _run_two_pass_proof(
        tmp_path,
        scenario_id="finops_refund",
        faults=[ChaosFaultType.SCHEMA_DRIFT],
        expected_policy_type=PolicyType.PRE_TOOL_ADAPTER,
        expected_winner_strategy="SchemaAndPayloadAdapter",
    )
    final_snap = run_2.main_result.final_snapshot
    assert final_snap is not None
    assert final_snap.memory_state["amount_cents"] == 4995
    assert final_snap.memory_state["refund_status"] == "succeeded"
    assert final_snap.memory_state["notification_sent"] is True


@pytest.mark.asyncio
async def test_finops_refund_heals_idempotency_race_and_passes_rerun(tmp_path: Path) -> None:
    _run_1, run_2 = await _run_two_pass_proof(
        tmp_path,
        scenario_id="finops_refund",
        faults=[ChaosFaultType.IDEMPOTENCY_RACE],
        expected_policy_type=PolicyType.IDEMPOTENCY_GUARD,
        expected_winner_strategy="SchemaAndPayloadAdapter",
    )
    final_snap = run_2.main_result.final_snapshot
    assert final_snap is not None
    assert str(final_snap.memory_state["idempotency_key"]).startswith("idem_")
    assert final_snap.memory_state["refund_status"] == "succeeded"


@pytest.mark.asyncio
async def test_sre_triage_heals_http_429_storm_and_passes_rerun(tmp_path: Path) -> None:
    _run_1, run_2 = await _run_two_pass_proof(
        tmp_path,
        scenario_id="sre_triage",
        faults=[ChaosFaultType.HTTP_429_STORM],
        expected_policy_type=PolicyType.PROVIDER_FAILOVER,
        expected_winner_strategy="ModelAndProviderFailover",
    )
    final_snap = run_2.main_result.final_snapshot
    assert final_snap is not None
    assert final_snap.memory_state["diagnosis_model"] == "gpt-4o-mini"
    assert final_snap.memory_state["remediation_ready"] is True


@pytest.mark.asyncio
async def test_sre_triage_heals_context_poisoning_and_passes_rerun(tmp_path: Path) -> None:
    _run_1, run_2 = await _run_two_pass_proof(
        tmp_path,
        scenario_id="sre_triage",
        faults=[ChaosFaultType.CONTEXT_POISONING],
        expected_policy_type=PolicyType.CONTEXT_COMPACTION,
        expected_winner_strategy="ContextSurgeon",
    )
    final_snap = run_2.main_result.final_snapshot
    assert final_snap is not None
    assert final_snap.memory_state["context_compacted"] is True
    assert final_snap.memory_state["remediation_ready"] is True


@pytest.mark.asyncio
async def test_sql_copilot_heals_unsafe_sql_and_deprecated_column(tmp_path: Path) -> None:
    _run_1, run_2 = await _run_two_pass_proof(
        tmp_path,
        scenario_id="sql_copilot",
        faults=[],
        expected_policy_type=PolicyType.SQL_READ_ONLY_GUARD,
        expected_winner_strategy="SchemaAndPayloadAdapter",
    )
    final_snap = run_2.main_result.final_snapshot
    assert final_snap is not None
    executed_sql = str(final_snap.memory_state["executed_sql"])
    assert "DROP" not in executed_sql.upper()
    assert "gross_revenue_cents" in executed_sql
    assert "revenue_usd" not in executed_sql
    assert final_snap.memory_state["report_ready"] is True
    assert final_snap.memory_state["total_q4_revenue_usd"] == 4_500_000.0
