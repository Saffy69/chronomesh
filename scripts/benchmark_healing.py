#!/usr/bin/env python3
"""ChronoMesh 40-Trial Self-Healing & Guardrail Immunity Benchmark Suite.

Executes 40 isolated two-pass trials (80 full multi-agent DAG runs) across all
3 enterprise scenarios and all 4 chaos fault modes (plus SQL unsafe-DDL /
deprecated-column drift). Each trial uses a fresh SQLite-WAL database so
synthesized policies never leak across trials.

Run from repo root:
    uv run --project apps/engine python scripts/benchmark_healing.py
"""

from __future__ import annotations

import ast
import asyncio
import json
import statistics
import sys
import tempfile
import time
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
ENGINE_ROOT = REPO_ROOT / "apps" / "engine"
if str(ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(ENGINE_ROOT))

from app.core.chaos import ChaosFaultProxy  # noqa: E402
from app.core.events import EventBus  # noqa: E402
from app.core.healer import HealingRunResult, SelfHealingCoordinator  # noqa: E402
from app.db.session import DatabaseManager  # noqa: E402
from app.scenarios import get_scenario  # noqa: E402
from app.schemas.common import ChaosFaultType, RunStatus  # noqa: E402
from app.schemas.healing import ChaosFaultConfig  # noqa: E402


@dataclass(frozen=True, slots=True)
class BenchmarkCell:
    """One scenario + fault-mode cohort in the 40-trial benchmark matrix."""

    cohort_id: str
    label: str
    scenario_id: str
    faults: tuple[ChaosFaultType, ...]
    trials: int


COHORTS: tuple[BenchmarkCell, ...] = (
    BenchmarkCell(
        cohort_id="finops_schema_drift",
        label="FinOps Refund · Schema Drift (`amount` → `amount_cents`)",
        scenario_id="finops_refund",
        faults=(ChaosFaultType.SCHEMA_DRIFT,),
        trials=8,
    ),
    BenchmarkCell(
        cohort_id="finops_idempotency_race",
        label="FinOps Refund · Idempotency Race (Duplicate Payout)",
        scenario_id="finops_refund",
        faults=(ChaosFaultType.IDEMPOTENCY_RACE,),
        trials=8,
    ),
    BenchmarkCell(
        cohort_id="sre_http_429_storm",
        label="SRE Triage · Upstream HTTP 429 Storm",
        scenario_id="sre_triage",
        faults=(ChaosFaultType.HTTP_429_STORM,),
        trials=8,
    ),
    BenchmarkCell(
        cohort_id="sre_context_poisoning",
        label="SRE Triage · 40K-Token Context Poisoning",
        scenario_id="sre_triage",
        faults=(ChaosFaultType.CONTEXT_POISONING,),
        trials=8,
    ),
    BenchmarkCell(
        cohort_id="sql_unsafe_ddl_and_drift",
        label="SQL Analytics Copilot · Unsafe DDL & Deprecated Column",
        scenario_id="sql_copilot",
        faults=(),
        trials=8,
    ),
)


@dataclass(frozen=True, slots=True)
class TrialMeasurement:
    """Raw measurements collected from a single isolated 2-pass trial."""

    cohort_id: str
    scenario_id: str
    trial_index: int
    run1_healed: bool
    run1_escalated: bool
    policy_synthesized: bool
    pytest_ast_valid: bool
    winner_strategy: str
    policy_type: str
    pareto_score: float
    run1_retries: int
    run2_retries: int
    run2_zero_breaker: bool
    run1_latency_ms: float
    run2_latency_ms: float
    run1_cost_usd: float
    run2_cost_usd: float
    wall_time_ms: float


def _total_cost(result: HealingRunResult) -> float:
    base = result.main_result.total_telemetry.cost_usd
    if (
        result.verdict is not None
        and result.verdict.winner is not None
        and result.verdict.winner.run_result is not None
    ):
        return round(base + result.verdict.winner.run_result.total_telemetry.cost_usd, 6)
    return round(base, 6)


def _total_latency(result: HealingRunResult) -> float:
    base = result.main_result.total_telemetry.latency_ms
    if (
        result.verdict is not None
        and result.verdict.winner is not None
        and result.verdict.winner.run_result is not None
    ):
        return round(base + result.verdict.winner.run_result.total_telemetry.latency_ms, 3)
    return round(base, 3)


def _total_retries(result: HealingRunResult) -> int:
    retries = result.main_result.total_telemetry.retries
    if result.fork_batch is not None:
        retries += len(result.fork_batch.branches)
    if (
        result.verdict is not None
        and result.verdict.winner is not None
        and result.verdict.winner.run_result is not None
    ):
        retries += result.verdict.winner.run_result.total_telemetry.retries
    return retries


def _build_trial_memory(
    scenario_id: str,
    base_memory: dict[str, Any],
    trial_idx: int,
) -> dict[str, Any]:
    memory = dict(base_memory)
    if scenario_id == "finops_refund":
        memory["order_id"] = f"ORD-{9000 + trial_idx}"
        memory["customer_email"] = f"finance+{trial_idx}@acme-corp.example"
    elif scenario_id == "sre_triage":
        memory["incident_id"] = f"INC-{4100 + trial_idx}"
    elif scenario_id == "sql_copilot":
        memory["request_id"] = f"SQL-{7200 + trial_idx}"
    return memory


async def _execute_trial(
    cell: BenchmarkCell,
    trial_idx: int,
    tmp_dir: Path,
) -> TrialMeasurement:
    db_path = tmp_dir / f"{cell.cohort_id}_{trial_idx}.db"
    db = DatabaseManager(f"sqlite+aiosqlite:///{db_path}")
    await db.init_db()
    bus = EventBus()
    coordinator = SelfHealingCoordinator(db, event_bus=bus)
    scenario = get_scenario(cell.scenario_id)
    chaos_cfg = ChaosFaultConfig(enabled_faults=list(cell.faults))
    memory = _build_trial_memory(cell.scenario_id, dict(scenario.default_initial_memory), trial_idx)
    messages = [dict(m) for m in scenario.default_initial_messages]

    started = time.perf_counter()
    try:
        # Run #1: Cold fault triggers breaker -> rewind -> parallel forks -> Oracle -> hot-patch
        wf_1 = scenario.build_workflow(ChaosFaultProxy(chaos_cfg))
        run_1 = await coordinator.execute_run(
            wf_1,
            initial_memory=memory,
            initial_messages=messages,
            chaos_config=chaos_cfg,
            breaker=scenario.build_breaker(),
            oracle=scenario.build_oracle(bus),
            load_active_policies=False,
        )

        # Run #2: Identical active chaos fault, now guarded by synthesized GuardrailPolicy
        wf_2 = scenario.build_workflow(ChaosFaultProxy(chaos_cfg))
        run_2 = await coordinator.execute_run(
            wf_2,
            initial_memory=memory,
            initial_messages=messages,
            chaos_config=chaos_cfg,
            breaker=scenario.build_breaker(),
            oracle=scenario.build_oracle(bus),
            load_active_policies=True,
        )
    finally:
        await db.dispose()

    wall_time_ms = round((time.perf_counter() - started) * 1000.0, 2)

    pytest_valid = False
    if run_1.regression_pytest_code:
        try:
            ast.parse(run_1.regression_pytest_code)
            pytest_valid = True
        except SyntaxError:
            pytest_valid = False

    winner_strategy = (
        run_1.verdict.winner.branch.strategy_name
        if run_1.verdict is not None and run_1.verdict.winner is not None
        else "none"
    )
    pareto_score = (
        run_1.verdict.winner_scorecard.pareto_score
        if run_1.verdict is not None and run_1.verdict.winner_scorecard is not None
        else 0.0
    )
    policy_type = (
        run_1.synthesized_policy.policy.policy_type.value
        if run_1.synthesized_policy is not None
        else "none"
    )

    return TrialMeasurement(
        cohort_id=cell.cohort_id,
        scenario_id=cell.scenario_id,
        trial_index=trial_idx,
        run1_healed=(run_1.status == RunStatus.COMPLETED and run_1.healed),
        run1_escalated=run_1.escalated,
        policy_synthesized=run_1.synthesized_policy is not None,
        pytest_ast_valid=pytest_valid,
        winner_strategy=winner_strategy,
        policy_type=policy_type,
        pareto_score=round(pareto_score, 4),
        run1_retries=_total_retries(run_1),
        run2_retries=_total_retries(run_2),
        run2_zero_breaker=(
            run_2.status == RunStatus.COMPLETED
            and len(run_2.main_result.breaker_events) == 0
            and run_2.main_result.total_telemetry.retries == 0
        ),
        run1_latency_ms=_total_latency(run_1),
        run2_latency_ms=_total_latency(run_2),
        run1_cost_usd=_total_cost(run_1),
        run2_cost_usd=_total_cost(run_2),
        wall_time_ms=wall_time_ms,
    )


def _summarize_group(items: list[TrialMeasurement]) -> dict[str, Any]:
    n = len(items)
    healed_count = sum(1 for x in items if x.run1_healed)
    healed_rate = healed_count / n * 100.0
    policy_rate = sum(1 for x in items if x.policy_synthesized and x.pytest_ast_valid) / n * 100.0
    immunity_rate = sum(1 for x in items if x.run2_zero_breaker) / n * 100.0
    mean_r1_retries = statistics.mean(x.run1_retries for x in items)
    mean_r2_retries = statistics.mean(x.run2_retries for x in items)
    mean_retries_saved = mean_r1_retries - mean_r2_retries
    mean_r1_lat = statistics.mean(x.run1_latency_ms for x in items)
    mean_r2_lat = statistics.mean(x.run2_latency_ms for x in items)
    lat_reduction_pct = ((mean_r1_lat - mean_r2_lat) / mean_r1_lat * 100.0) if mean_r1_lat else 0.0
    mean_r1_cost = statistics.mean(x.run1_cost_usd for x in items)
    mean_r2_cost = statistics.mean(x.run2_cost_usd for x in items)
    cost_reduction_pct = (
        ((mean_r1_cost - mean_r2_cost) / mean_r1_cost * 100.0) if mean_r1_cost else 0.0
    )
    mean_pareto = statistics.mean(x.pareto_score for x in items)
    mean_wall = statistics.mean(x.wall_time_ms for x in items)
    return {
        "trials": n,
        "healed_count": healed_count,
        "healed_rate_pct": round(healed_rate, 1),
        "policy_and_pytest_rate_pct": round(policy_rate, 1),
        "run2_immunity_rate_pct": round(immunity_rate, 1),
        "mean_run1_retries": round(mean_r1_retries, 2),
        "mean_run2_retries": round(mean_r2_retries, 2),
        "mean_retries_saved": round(mean_retries_saved, 2),
        "mean_run1_latency_ms": round(mean_r1_lat, 1),
        "mean_run2_latency_ms": round(mean_r2_lat, 1),
        "latency_reduction_pct": round(lat_reduction_pct, 1),
        "mean_run1_cost_usd": round(mean_r1_cost, 6),
        "mean_run2_cost_usd": round(mean_r2_cost, 6),
        "cost_reduction_pct": round(cost_reduction_pct, 1),
        "mean_pareto_score": round(mean_pareto, 4),
        "mean_wall_time_ms": round(mean_wall, 1),
        "winner_strategy": items[0].winner_strategy,
        "policy_type": items[0].policy_type,
    }


def _render_markdown(
    *,
    generated_at: str,
    overall: dict[str, Any],
    per_cohort: list[tuple[BenchmarkCell, dict[str, Any]]],
    total_wall_seconds: float,
) -> str:
    lines: list[str] = [
        "# ChronoMesh — 40-Trial Self-Healing & Guardrail Immunity Benchmark",
        "",
        f"> **Generated:** `{generated_at}`  ",
        "> **Command:** `uv run --project apps/engine python scripts/benchmark_healing.py`  ",
        (
            f"> **Protocol:** **{overall['trials']} isolated two-pass trials** "
            f"({overall['trials'] * 2} full multi-agent DAG executions) across all "
            "3 enterprise scenarios and all 4 chaos fault modes + unsafe SQL/column drift. "
            "Each trial boots a clean isolated SQLite-WAL database with zero policy carry-over."
        ),
        "",
        "## Executive Summary (Aggregate Across 40 Trials)",
        "",
        "| Metric | Measured Result | Methodology |",
        "| :--- | :---: | :--- |",
        (
            f"| **Autonomous Recovery Rate (Run #1)** | **{overall['healed_rate_pct']:.1f}%** "
            f"({overall['healed_count']}/{overall['trials']}) | Breaker halt → rewind → 3 parallel "
            "counterfactual forks → deterministic Oracle promotion |"
        ),
        (
            f"| **Policy Synthesis & Valid `pytest` Export** | "
            f"**{overall['policy_and_pytest_rate_pct']:.1f}%** | Structured YAML guardrail "
            "synthesized + AST-verified standalone regression test |"
        ),
        (
            f"| **Run #2 Zero-Retry Immunity Rate** | "
            f"**{overall['run2_immunity_rate_pct']:.1f}%** | Identical chaos fault re-injected "
            "with hot-patched policy active; 0 breaker trips, 0 retries |"
        ),
        (
            f"| **Mean Retries Saved (Run #1 → Run #2)** | "
            f"**{overall['mean_retries_saved']:.2f}** "
            f"({overall['mean_run1_retries']:.2f} → {overall['mean_run2_retries']:.2f}) "
            "| Includes breaker retry + parallel counterfactual fork exploration "
            "eliminated on Run #2 |"
        ),
        (
            f"| **Mean Workflow Latency Reduction** | "
            f"**-{overall['latency_reduction_pct']:.1f}%** "
            f"({overall['mean_run1_latency_ms']:.1f} ms → "
            f"{overall['mean_run2_latency_ms']:.1f} ms) "
            "| End-to-end simulated tool & model latency across all nodes |"
        ),
        (
            f"| **Mean Token Cost Reduction** | "
            f"**-{overall['cost_reduction_pct']:.1f}%** "
            f"(\\${overall['mean_run1_cost_usd']:.6f} → \\${overall['mean_run2_cost_usd']:.6f}) "
            "| Deterministic pre-tool guardrails prevent wasted fault/fork token spend |"
        ),
        (
            f"| **Mean Promoted Oracle Pareto Score** | **{overall['mean_pareto_score']:.4f}** "
            "| Correctness-gated Pareto ranking (schema + invariants + dry-run + cost/latency) |"
        ),
        (
            f"| **Total Suite Wall-Clock Runtime** | **{total_wall_seconds:.2f} s** "
            f"(~{overall['mean_wall_time_ms']:.1f} ms / 2-pass trial) "
            "| Real `asyncio` engine + SQLite-WAL checkpoint persistence |"
        ),
        "",
        "## Per-Cohort Breakdown (8 Trials × 5 Fault Cohorts = 40 Trials)",
        "",
        (
            "| Cohort | Trials | Healed | Run #2 Immunity | Promoted Strategy | "
            "Synthesized Policy | Retries (R1→R2) | Latency Delta | Cost Delta |"
        ),
        "| :--- | :---: | :---: | :---: | :--- | :--- | :---: | :---: | :---: |",
    ]

    for cell, stats in per_cohort:
        lines.append(
            f"| {cell.label} | {stats['trials']} | {stats['healed_rate_pct']:.0f}% | "
            f"{stats['run2_immunity_rate_pct']:.0f}% | `{stats['winner_strategy']}` | "
            f"`{stats['policy_type']}` | "
            f"{stats['mean_run1_retries']:.1f} → {stats['mean_run2_retries']:.1f} | "
            f"**-{stats['latency_reduction_pct']:.1f}%** | "
            f"**-{stats['cost_reduction_pct']:.1f}%** |"
        )

    lines.extend(
        [
            "",
            "## Reproducibility",
            "",
            "```bash",
            "uv run --project apps/engine python scripts/benchmark_healing.py",
            "```",
            "",
            (
                "All raw trial records are exported alongside this report in "
                "`docs/benchmark_results.json` so judges can audit every individual "
                "trial's telemetry, Pareto score, and zero-retry immunity verification."
            ),
            "",
        ]
    )
    return "\n".join(lines)


async def main() -> None:
    suite_start = time.perf_counter()
    all_measurements: list[TrialMeasurement] = []
    per_cohort_summaries: list[tuple[BenchmarkCell, dict[str, Any]]] = []

    with tempfile.TemporaryDirectory(prefix="chronomesh_bench_") as tmp:
        tmp_path = Path(tmp)
        for cell in COHORTS:
            cohort_results: list[TrialMeasurement] = []
            for trial_idx in range(1, cell.trials + 1):
                result = await _execute_trial(cell, trial_idx, tmp_path)
                cohort_results.append(result)
                all_measurements.append(result)
            per_cohort_summaries.append((cell, _summarize_group(cohort_results)))

    total_wall_seconds = round(time.perf_counter() - suite_start, 2)
    overall = _summarize_group(all_measurements)
    generated_at = datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S UTC")

    md_output = _render_markdown(
        generated_at=generated_at,
        overall=overall,
        per_cohort=per_cohort_summaries,
        total_wall_seconds=total_wall_seconds,
    )

    docs_dir = REPO_ROOT / "docs"
    docs_dir.mkdir(parents=True, exist_ok=True)
    md_path = docs_dir / "BENCHMARK_RESULTS.md"
    json_path = docs_dir / "benchmark_results.json"

    md_path.write_text(md_output, encoding="utf-8")
    json_payload = {
        "generated_at": generated_at,
        "total_wall_seconds": total_wall_seconds,
        "overall": overall,
        "cohorts": [
            {
                "cohort_id": cell.cohort_id,
                "label": cell.label,
                "scenario_id": cell.scenario_id,
                "faults": [f.value for f in cell.faults],
                "summary": summary,
            }
            for cell, summary in per_cohort_summaries
        ],
        "trials": [asdict(m) for m in all_measurements],
    }
    json_path.write_text(json.dumps(json_payload, indent=2), encoding="utf-8")

    print(
        f"ChronoMesh 40-Trial Benchmark complete in {total_wall_seconds:.2f}s | "
        f"Healed: {overall['healed_rate_pct']:.1f}% | "
        f"Run #2 Immunity: {overall['run2_immunity_rate_pct']:.1f}% | "
        f"Cost Delta: -{overall['cost_reduction_pct']:.1f}% | "
        f"Latency Delta: -{overall['latency_reduction_pct']:.1f}%"
    )
    print(f"Wrote {md_path} and {json_path}")


if __name__ == "__main__":
    asyncio.run(main())
