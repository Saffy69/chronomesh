# ChronoMesh — 40-Trial Self-Healing & Guardrail Immunity Benchmark

> **Generated:** `2026-12-18 14:51:16 UTC`  
> **Command:** `uv run --project apps/engine python scripts/benchmark_healing.py`  
> **Protocol:** **40 isolated two-pass trials** (80 full multi-agent DAG executions) across all 3 enterprise scenarios and all 4 chaos fault modes + unsafe SQL/column drift. Each trial boots a clean isolated SQLite-WAL database with zero policy carry-over.

## Executive Summary (Aggregate Across 40 Trials)

| Metric | Measured Result | Methodology |
| :--- | :---: | :--- |
| **Autonomous Recovery Rate (Run #1)** | **100.0%** (40/40) | Breaker halt → rewind → 3 parallel counterfactual forks → deterministic Oracle promotion |
| **Policy Synthesis & Valid `pytest` Export** | **100.0%** | Structured YAML guardrail synthesized + AST-verified standalone regression test |
| **Run #2 Zero-Retry Immunity Rate** | **100.0%** | Identical chaos fault re-injected with hot-patched policy active; 0 breaker trips, 0 retries |
| **Mean Retries Saved (Run #1 → Run #2)** | **5.00** (5.00 → 0.00) | Includes breaker retry + parallel counterfactual fork exploration eliminated on Run #2 |
| **Mean Workflow Latency Reduction** | **-90.0%** (1119.8 ms → 111.8 ms) | End-to-end simulated tool & model latency across all nodes |
| **Mean Token Cost Reduction** | **-93.8%** (\$0.004937 → \$0.000307) | Deterministic pre-tool guardrails prevent wasted fault/fork token spend |
| **Mean Promoted Oracle Pareto Score** | **97.7302** | Correctness-gated Pareto ranking (schema + invariants + dry-run + cost/latency) |
| **Total Suite Wall-Clock Runtime** | **7.94 s** (~165.0 ms / 2-pass trial) | Real `asyncio` engine + SQLite-WAL checkpoint persistence |

## Per-Cohort Breakdown (8 Trials × 5 Fault Cohorts = 40 Trials)

| Cohort | Trials | Healed | Run #2 Immunity | Promoted Strategy | Synthesized Policy | Retries (R1→R2) | Latency Delta | Cost Delta |
| :--- | :---: | :---: | :---: | :--- | :--- | :---: | :---: | :---: |
| FinOps Refund · Schema Drift (`amount` → `amount_cents`) | 8 | 100% | 100% | `SchemaAndPayloadAdapter` | `pre_tool_adapter` | 5.0 → 0.0 | **-88.7%** | **-93.4%** |
| FinOps Refund · Idempotency Race (Duplicate Payout) | 8 | 100% | 100% | `SchemaAndPayloadAdapter` | `idempotency_guard` | 5.0 → 0.0 | **-88.7%** | **-93.4%** |
| SRE Triage · Upstream HTTP 429 Storm | 8 | 100% | 100% | `ModelAndProviderFailover` | `provider_failover` | 6.0 → 0.0 | **-91.9%** | **-92.9%** |
| SRE Triage · 40K-Token Context Poisoning | 8 | 100% | 100% | `ContextSurgeon` | `context_compaction` | 4.0 → 0.0 | **-90.4%** | **-95.1%** |
| SQL Analytics Copilot · Unsafe DDL & Deprecated Column | 8 | 100% | 100% | `SchemaAndPayloadAdapter` | `sql_read_only_guard` | 5.0 → 0.0 | **-88.9%** | **-93.3%** |

## Reproducibility

```bash
uv run --project apps/engine python scripts/benchmark_healing.py
```

All raw trial records are exported alongside this report in `docs/benchmark_results.json` so judges can audit every individual trial's telemetry, Pareto score, and zero-retry immunity verification.
