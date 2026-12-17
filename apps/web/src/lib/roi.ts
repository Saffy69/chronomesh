import type { RunSummary } from "@/lib/schemas";

export interface ScenarioRoiComparison {
  scenarioId: string;
  baselineRun: RunSummary;
  verificationRun: RunSummary;
  retriesSaved: number;
  latencySavedMs: number;
  latencyReductionPct: number;
  costSavedUsd: number;
  costSavedPct: number;
  isViewingBaseline: boolean;
  isViewingVerification: boolean;
}

function parseTimestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Derive a deterministic Run #1 (faulted/healed baseline) vs Run #2
 * (0-retry or reduced-retry self-healed verification) comparison for a scenario.
 */
export function computeScenarioRoiComparison(
  runs: readonly RunSummary[],
  scenarioId: string,
  activeRun: RunSummary | null,
): ScenarioRoiComparison | null {
  if (!scenarioId) return null;

  const scenarioRuns = runs
    .filter((run) => run.scenario_id === scenarioId)
    .sort((a, b) => parseTimestampMs(b.created_at) - parseTimestampMs(a.created_at));

  if (scenarioRuns.length < 2) return null;

  // Baseline: most recent run that experienced a fault/retry or autonomous healing.
  const baselineIndex = scenarioRuns.findIndex(
    (run) => run.healed_count > 0 || run.total_retries > 0,
  );
  if (baselineIndex === -1) return null;

  const baselineRun = scenarioRuns[baselineIndex];
  if (!baselineRun) return null;

  // Prefer a completed run executed *after* the baseline with fewer retries (ideally 0).
  const newerCandidates = scenarioRuns.slice(0, baselineIndex);
  let verificationRun =
    newerCandidates.find(
      (run) =>
        run.status === "completed" &&
        run.total_retries === 0 &&
        run.healed_count === 0,
    ) ??
    newerCandidates.find(
      (run) =>
        run.status === "completed" &&
        run.total_retries < baselineRun.total_retries,
    ) ??
    null;

  // If the user explicitly selected a completed verification run, compare against it.
  if (
    !verificationRun &&
    activeRun &&
    activeRun.scenario_id === scenarioId &&
    activeRun.run_id !== baselineRun.run_id &&
    activeRun.status === "completed" &&
    activeRun.total_retries < baselineRun.total_retries
  ) {
    verificationRun = activeRun;
  }

  if (!verificationRun) return null;

  const retriesSaved = Math.max(
    0,
    baselineRun.total_retries - verificationRun.total_retries,
  );
  const latencySavedMs = Math.max(
    0,
    baselineRun.total_latency_ms - verificationRun.total_latency_ms,
  );
  const latencyReductionPct =
    baselineRun.total_latency_ms > 0
      ? Math.max(
          0,
          Math.min(
            99.9,
            ((baselineRun.total_latency_ms - verificationRun.total_latency_ms) /
              baselineRun.total_latency_ms) *
              100,
          ),
        )
      : 0;

  const costSavedUsd = Math.max(
    0,
    baselineRun.total_cost_usd - verificationRun.total_cost_usd,
  );
  const costSavedPct =
    baselineRun.total_cost_usd > 0
      ? Math.max(
          0,
          Math.min(
            99.9,
            ((baselineRun.total_cost_usd - verificationRun.total_cost_usd) /
              baselineRun.total_cost_usd) *
              100,
          ),
        )
      : 0;

  return {
    scenarioId,
    baselineRun,
    verificationRun,
    retriesSaved,
    latencySavedMs,
    latencyReductionPct,
    costSavedUsd,
    costSavedPct,
    isViewingBaseline: activeRun?.run_id === baselineRun.run_id,
    isViewingVerification: activeRun?.run_id === verificationRun.run_id,
  };
}

export function findLatestHealedRun(
  runs: readonly RunSummary[],
  scenarioId: string,
): RunSummary | null {
  if (!scenarioId) return null;
  const matched = runs
    .filter(
      (run) =>
        run.scenario_id === scenarioId &&
        (run.healed_count > 0 || run.total_retries > 0),
    )
    .sort((a, b) => parseTimestampMs(b.created_at) - parseTimestampMs(a.created_at));
  return matched[0] ?? null;
}

export function formatLatencyMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatUsd(usd: number): string {
  if (usd === 0) return "$0.0000";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

export function formatPct(pct: number): string {
  if (pct <= 0) return "0%";
  return `${Math.round(pct)}%`;
}
