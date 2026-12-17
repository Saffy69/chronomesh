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
        className={`flex items-center gap-1.5 rounded border px-3 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          hasActivePolicies
            ? "border-[#2B3B55] bg-[#121A2B] text-slate-200 hover:border-[#3E5375] hover:bg-[#162033]"
            : "border-sky-500/45 bg-sky-500/15 text-sky-100 hover:border-sky-400/70 hover:bg-sky-500/22"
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
        className={`flex items-center gap-1.5 rounded border px-3 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
          hasActivePolicies
            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:border-emerald-400/75 hover:bg-emerald-500/22"
            : "border-[#1E293B] bg-[#090D16] text-slate-500"
        }`}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span className="whitespace-nowrap">Re-Run (Verify Self-Healing)</span>
        {hasActivePolicies && (
          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-emerald-300">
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E293B]/80 bg-[#090D16]/90 px-4 py-1.5">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Self-Healing Verified
          </span>

          <span className="h-3 w-px bg-[#1E293B]" aria-hidden="true" />

          {/* Run #1 Pill */}
          <button
            type="button"
            onClick={() => void selectRun(comparison.baselineRun.run_id)}
            className={`flex items-center gap-1.5 rounded border px-2 py-0.5 tabular-nums transition-colors ${
              comparison.isViewingBaseline
                ? "border-amber-500/50 bg-amber-500/15 text-amber-200"
                : "border-[#1E293B] bg-[#0D1320] text-slate-400 hover:border-[#334155] hover:text-slate-200"
            }`}
          >
            <span className="text-[10px] uppercase text-amber-400">Run #1</span>
            <span>{comparison.baselineRun.total_retries} retries</span>
            <span className="text-slate-600">·</span>
            <span>{formatLatencyMs(comparison.baselineRun.total_latency_ms)}</span>
            <span className="text-slate-600">·</span>
            <span>{formatUsd(comparison.baselineRun.total_cost_usd)}</span>
          </button>

          <ArrowRight className="h-3 w-3 text-slate-600" aria-hidden="true" />

          {/* Run #2 Pill */}
          <button
            type="button"
            onClick={() => void selectRun(comparison.verificationRun.run_id)}
            className={`flex items-center gap-1.5 rounded border px-2 py-0.5 tabular-nums transition-colors ${
              comparison.isViewingVerification
                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                : "border-[#1E293B] bg-[#0D1320] text-slate-400 hover:border-[#334155] hover:text-slate-200"
            }`}
          >
            <span className="text-[10px] uppercase text-emerald-400">
              Run #2
            </span>
            <span>{comparison.verificationRun.total_retries} retries</span>
            <span className="text-slate-600">·</span>
            <span>
              {formatLatencyMs(comparison.verificationRun.total_latency_ms)}
            </span>
            <span className="text-slate-600">·</span>
            <span>{formatUsd(comparison.verificationRun.total_cost_usd)}</span>
          </button>
        </div>

        {/* Delta Summary Badges */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums">
          <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
            -{comparison.retriesSaved}{" "}
            {comparison.retriesSaved === 1 ? "retry" : "retries"}
          </span>
          {comparison.latencyReductionPct > 0 && (
            <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
              -{formatPct(comparison.latencyReductionPct)} latency
            </span>
          )}
          {comparison.costSavedPct > 0 && (
            <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
              -{formatPct(comparison.costSavedPct)} token cost
            </span>
          )}
        </div>
      </div>
    );
  }

  // Prompt right after Run #1 synthesizes a guardrail policy and Run #2 hasn't run yet.
  if (latestHealedRun && activeScenarioPolicies.length > 0 && !isRunStreaming) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E293B]/80 bg-[#090D16]/90 px-4 py-1.5">
        <div className="flex items-center gap-2 text-[11px] text-slate-300">
          <ShieldCheck
            className="h-3.5 w-3.5 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <span>
            Guardrail policy hot-patched from{" "}
            <span className="font-mono text-slate-200">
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
          className="rounded border border-emerald-500/45 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-300 transition-colors hover:border-emerald-400/70 hover:bg-emerald-500/20 disabled:opacity-40"
        >
          Verify Now →
        </button>
      </div>
    );
  }

  return null;
}
