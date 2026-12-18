"use client";

import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Play,
  RotateCw,
  ShieldCheck,
} from "lucide-react";
import { useMemo } from "react";
import {
  computeScenarioRoiComparison,
  findLatestHealedRun,
  formatLatencyMs,
  formatPct,
  formatUsd,
} from "@/lib/roi";
import { useRunStore } from "@/store/useRunStore";

interface RunActionButtonsProps {
  engineOnline: boolean;
}

export function RunActionButtons({ engineOnline }: RunActionButtonsProps) {
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const enabledFaults = useRunStore((s) => s.enabledFaults);
  const policies = useRunStore((s) => s.policies);
  const isLaunchingRun = useRunStore((s) => s.isLaunchingRun);
  const activeRunStatus = useRunStore((s) => s.runDetail?.run.status ?? null);
  const launchRun = useRunStore((s) => s.launchRun);

  const activeScenarioPolicies = useMemo(
    () =>
      policies.filter(
        (item) =>
          item.policy.scenario_id === selectedScenarioId && item.policy.enabled,
      ),
    [policies, selectedScenarioId],
  );

  const hasActivePolicies = activeScenarioPolicies.length > 0;
  const isRunStreaming =
    activeRunStatus === "running" || activeRunStatus === "healing";
  const isBusy = isLaunchingRun || isRunStreaming;
  const canExecute = engineOnline && selectedScenarioId.length > 0 && !isBusy;

  const triggerRun = (loadActivePolicies: boolean) => {
    if (!canExecute) return;
    void launchRun({
      scenario_id: selectedScenarioId,
      chaos_config: {
        enabled_faults: [...enabledFaults],
        target_node_id: null,
        inject_on_attempt: 1,
      },
      load_active_policies: loadActivePolicies,
      async_mode: true,
    });
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={!canExecute}
        onClick={() => triggerRun(!hasActivePolicies)}
        title={
          hasActivePolicies
            ? "Execute a fresh unpatched baseline run (ignoring active policies) to demonstrate live fault detection and counterfactual healing"
            : "Execute the selected scenario with armed chaos faults and live SSE streaming"
        }
        className={`flex cursor-pointer items-center gap-1.5 border px-3.5 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          hasActivePolicies
            ? "border-[var(--line-strong)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)] hover:bg-[var(--surface)]"
            : "border-[var(--cobalt)] bg-[var(--cobalt)] text-white hover:border-[var(--cobalt-hover)] hover:bg-[var(--cobalt-hover)]"
        }`}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
        )}
        <span className="whitespace-nowrap">
          {hasActivePolicies ? "Execute Baseline" : "Execute Run"}
        </span>
      </button>

      <button
        type="button"
        disabled={!canExecute || !hasActivePolicies}
        onClick={() => triggerRun(true)}
        title={
          hasActivePolicies
            ? `Re-run ${selectedScenarioId} with the exact same chaos faults and ${activeScenarioPolicies.length} hot-patched guardrail ${activeScenarioPolicies.length === 1 ? "policy" : "policies"} active to verify 0-retry self-healing`
            : "Execute a faulted run first to synthesize a guardrail policy (or enable one in Policy Diff)"
        }
        className={`flex cursor-pointer items-center gap-1.5 border px-3.5 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
          hasActivePolicies
            ? "border-[var(--cobalt)] bg-[var(--cobalt)] text-white hover:border-[var(--cobalt-hover)] hover:bg-[var(--cobalt-hover)]"
            : "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)]"
        }`}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span className="whitespace-nowrap">Re-Run (Verify Self-Healing)</span>
        {hasActivePolicies && (
          <span className="bg-white/20 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-white">
            {activeScenarioPolicies.length}p
          </span>
        )}
      </button>
    </div>
  );
}

interface RunComparisonStripProps {
  engineOnline: boolean;
}

export function RunComparisonStrip({ engineOnline }: RunComparisonStripProps) {
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const enabledFaults = useRunStore((s) => s.enabledFaults);
  const runs = useRunStore((s) => s.runs);
  const activeRun = useRunStore((s) => s.runDetail?.run ?? null);
  const policies = useRunStore((s) => s.policies);
  const isLaunchingRun = useRunStore((s) => s.isLaunchingRun);
  const selectRun = useRunStore((s) => s.selectRun);
  const launchRun = useRunStore((s) => s.launchRun);

  const activeScenarioPolicies = useMemo(
    () =>
      policies.filter(
        (item) =>
          item.policy.scenario_id === selectedScenarioId && item.policy.enabled,
      ),
    [policies, selectedScenarioId],
  );

  const comparison = useMemo(
    () => computeScenarioRoiComparison(runs, selectedScenarioId, activeRun),
    [runs, selectedScenarioId, activeRun],
  );

  const latestHealedRun = useMemo(
    () => findLatestHealedRun(runs, selectedScenarioId),
    [runs, selectedScenarioId],
  );

  const isRunStreaming =
    activeRun?.status === "running" || activeRun?.status === "healing";

  if (comparison) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--paper)] px-4 py-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Self-Healing Verified
          </span>

          <span className="h-3 w-px bg-[var(--line)]" aria-hidden="true" />

          {/* Run #1 Pill */}
          <button
            type="button"
            onClick={() => void selectRun(comparison.baselineRun.run_id)}
            className={`flex cursor-pointer items-center gap-1.5 border px-2 py-0.5 tabular-nums transition-colors ${
              comparison.isViewingBaseline
                ? "border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--amber)]"
                : "border-[var(--line)] bg-[var(--surface)] text-[var(--body)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
            }`}
          >
            <span className="text-[10px] font-semibold uppercase text-[var(--amber)]">
              Run #1
            </span>
            <span>{comparison.baselineRun.total_retries} retries</span>
            <span className="text-[var(--line-strong)]">·</span>
            <span>{formatLatencyMs(comparison.baselineRun.total_latency_ms)}</span>
            <span className="text-[var(--line-strong)]">·</span>
            <span>{formatUsd(comparison.baselineRun.total_cost_usd)}</span>
          </button>

          <ArrowRight className="h-3 w-3 text-[var(--mute)]" aria-hidden="true" />

          {/* Run #2 Pill */}
          <button
            type="button"
            onClick={() => void selectRun(comparison.verificationRun.run_id)}
            className={`flex cursor-pointer items-center gap-1.5 border px-2 py-0.5 tabular-nums transition-colors ${
              comparison.isViewingVerification
                ? "border-[var(--emerald)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
                : "border-[var(--line)] bg-[var(--surface)] text-[var(--body)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
            }`}
          >
            <span className="text-[10px] font-semibold uppercase text-[var(--emerald)]">
              Run #2
            </span>
            <span>{comparison.verificationRun.total_retries} retries</span>
            <span className="text-[var(--line-strong)]">·</span>
            <span>
              {formatLatencyMs(comparison.verificationRun.total_latency_ms)}
            </span>
            <span className="text-[var(--line-strong)]">·</span>
            <span>{formatUsd(comparison.verificationRun.total_cost_usd)}</span>
          </button>
        </div>

        {/* Delta Summary Badges */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums">
          <span className="border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2 py-0.5 font-medium text-[var(--emerald)]">
            -{comparison.retriesSaved}{" "}
            {comparison.retriesSaved === 1 ? "retry" : "retries"}
          </span>
          {comparison.latencyReductionPct > 0 && (
            <span className="border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2 py-0.5 font-medium text-[var(--emerald)]">
              -{formatPct(comparison.latencyReductionPct)} latency
            </span>
          )}
          {comparison.costSavedPct > 0 && (
            <span className="border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2 py-0.5 font-medium text-[var(--emerald)]">
              -{formatPct(comparison.costSavedPct)} token cost
            </span>
          )}
        </div>
      </div>
    );
  }

  if (latestHealedRun && activeScenarioPolicies.length > 0 && !isRunStreaming) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--paper)] px-4 py-2">
        <div className="flex items-center gap-2 text-[12px] text-[var(--body)]">
          <ShieldCheck
            className="h-3.5 w-3.5 shrink-0 text-[var(--emerald)]"
            aria-hidden="true"
          />
          <span>
            Guardrail policy hot-patched from{" "}
            <span className="font-mono font-medium text-[var(--ink)]">
              {latestHealedRun.run_id}
            </span>{" "}
            ({latestHealedRun.total_retries} retries,{" "}
            {formatLatencyMs(latestHealedRun.total_latency_ms)}). Re-run under
            the same chaos fault to verify 0-retry immunity.
          </span>
        </div>

        <button
          type="button"
          disabled={!engineOnline || isLaunchingRun}
          onClick={() =>
            void launchRun({
              scenario_id: selectedScenarioId,
              chaos_config: {
                enabled_faults: [...enabledFaults],
                target_node_id: null,
                inject_on_attempt: 1,
              },
              load_active_policies: true,
              async_mode: true,
            })
          }
          className="cursor-pointer border border-[var(--cobalt)] bg-[var(--cobalt)] px-2.5 py-1 font-mono text-[10px] font-medium text-white transition-colors hover:bg-[var(--cobalt-hover)] disabled:opacity-40"
        >
          Verify Now →
        </button>
      </div>
    );
  }

  return null;
}
