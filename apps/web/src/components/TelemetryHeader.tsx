"use client";

import { RefreshCw, ShieldCheck } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import {
  computeScenarioRoiComparison,
  formatLatencyMs,
  formatPct,
  formatUsd,
} from "@/lib/roi";
import type { HealthResponse } from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

export type EngineConnectionState =
  | { status: "connecting" }
  | { status: "online"; health: HealthResponse; latencyMs: number }
  | { status: "offline"; error: string };

interface TelemetryHeaderProps {
  connection: EngineConnectionState;
  engineUrl: string;
  onRefresh: () => void;
  refreshing: boolean;
  rightActionsSlot?: ReactNode;
}

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.floor(seconds % 60);
  if (mins < 60) return `${mins}m ${rem}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function TelemetryHeader({
  connection,
  engineUrl,
  onRefresh,
  refreshing,
  rightActionsSlot,
}: TelemetryHeaderProps) {
  const runs = useRunStore((s) => s.runs);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const activeRun = useRunStore((s) => s.runDetail?.run ?? null);
  const policies = useRunStore((s) => s.policies);

  const isOnline = connection.status === "online";
  const isDegraded = isOnline && connection.health.status !== "ok";

  const comparison = useMemo(
    () => computeScenarioRoiComparison(runs, selectedScenarioId, activeRun),
    [runs, selectedScenarioId, activeRun],
  );

  const activePoliciesTotal = useMemo(
    () => policies.filter((item) => item.policy.enabled).length,
    [policies],
  );

  const activePoliciesForScenario = useMemo(
    () =>
      policies.filter(
        (item) =>
          item.policy.enabled &&
          item.policy.scenario_id === selectedScenarioId,
      ).length,
    [policies, selectedScenarioId],
  );

  const dotClass =
    connection.status === "connecting"
      ? "bg-amber-400"
      : connection.status === "offline"
        ? "bg-red-500"
        : isDegraded
          ? "bg-amber-400"
          : "bg-emerald-500";

  const statusLabel =
    connection.status === "connecting"
      ? "CONNECTING"
      : connection.status === "offline"
        ? "OFFLINE"
        : isDegraded
          ? "DEGRADED"
          : "ONLINE";

  const engineTooltip =
    connection.status === "online"
      ? `${engineUrl}/healthz · SQLite ${connection.health.db_journal_mode.toUpperCase()} · ${connection.health.deterministic_fallback_enabled ? "Deterministic Fallback ON" : "Live LLM Only"} · RTT ${connection.latencyMs}ms · Uptime ${formatUptime(connection.health.uptime_seconds)}`
      : connection.status === "offline"
        ? `${engineUrl}/healthz — ${connection.error}`
        : `Connecting to ${engineUrl}/healthz`;

  const retriesValue =
    activeRun !== null ? String(activeRun.total_retries) : "—";
  const latencyValue =
    activeRun !== null ? formatLatencyMs(activeRun.total_latency_ms) : "—";
  const costValue =
    activeRun !== null ? formatUsd(activeRun.total_cost_usd) : "—";

  const retriesSavedBadge =
    comparison && comparison.retriesSaved > 0
      ? `-${comparison.retriesSaved} saved`
      : null;
  const latencyDeltaBadge =
    comparison && comparison.latencyReductionPct > 0
      ? `-${formatPct(comparison.latencyReductionPct)}`
      : null;
  const costDeltaBadge =
    comparison && comparison.costSavedPct > 0
      ? `-${formatPct(comparison.costSavedPct)}`
      : null;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#1E293B] bg-[#0D1320] px-4">
      {/* Left: Brand Identity */}
      <div className="flex shrink-0 items-center gap-2.5">
        <div className="flex items-center gap-2">
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            className="shrink-0 text-emerald-400"
          >
            <rect
              x="1.5"
              y="1.5"
              width="15"
              height="15"
              rx="3"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <circle cx="5.5" cy="9" r="1.5" fill="currentColor" />
            <circle cx="12.5" cy="5.5" r="1.5" fill="#F59E0B" />
            <circle cx="12.5" cy="12.5" r="1.5" fill="currentColor" />
            <path
              d="M7 9H9.25L11.2 6.3M9.25 9L11.2 11.7"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
          <span className="text-[13px] font-semibold tracking-tight text-slate-100">
            ChronoMesh
          </span>
        </div>

        <span className="hidden h-3.5 w-px bg-[#1E293B] sm:inline-block" aria-hidden="true" />

        <span className="hidden font-mono text-[10px] uppercase tracking-wider text-slate-400 sm:inline">
          Control Plane
        </span>

        {isOnline && (
          <span className="hidden rounded border border-[#1E293B] bg-[#121A2B] px-1.5 py-0.5 font-mono text-[10px] text-slate-500 xl:inline">
            v{connection.health.version}
          </span>
        )}
      </div>

      {/* Center: Top Telemetry ROI Bar */}
      <div
        aria-label="Live self-healing ROI telemetry"
        className="hidden min-w-0 items-center gap-4 lg:flex xl:gap-5"
      >
        <RoiMetricCell
          label="RETRIES"
          value={retriesValue}
          delta={retriesSavedBadge}
          deltaTitle={
            comparison
              ? `Retries saved vs Run #1 (${comparison.baselineRun.total_retries} -> ${comparison.verificationRun.total_retries})`
              : undefined
          }
          accent={
            activeRun && activeRun.total_retries === 0 && comparison
              ? "emerald"
              : activeRun && activeRun.total_retries > 0
                ? "amber"
                : "muted"
          }
        />

        <span className="h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

        <RoiMetricCell
          label="LATENCY"
          value={latencyValue}
          delta={latencyDeltaBadge}
          deltaTitle={
            comparison
              ? `Latency reduction vs Run #1 (${formatLatencyMs(comparison.baselineRun.total_latency_ms)} -> ${formatLatencyMs(comparison.verificationRun.total_latency_ms)})`
              : undefined
          }
          accent={latencyDeltaBadge ? "emerald" : "muted"}
        />

        <span className="h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

        <RoiMetricCell
          label="TOKEN COST"
          value={costValue}
          delta={costDeltaBadge}
          deltaTitle={
            comparison
              ? `Token cost saved vs Run #1 (${formatUsd(comparison.baselineRun.total_cost_usd)} -> ${formatUsd(comparison.verificationRun.total_cost_usd)})`
              : undefined
          }
          accent={costDeltaBadge ? "emerald" : "muted"}
        />

        <span className="h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

        <div
          title={`${activePoliciesForScenario} enabled for current scenario · ${activePoliciesTotal} enabled across all scenarios`}
          className="flex items-center gap-1.5"
        >
          <span className="font-mono text-[10px] tracking-wider text-slate-500">
            POLICIES
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
              activePoliciesForScenario > 0
                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                : "border-[#1E293B] bg-[#090D16] text-slate-400"
            }`}
          >
            {activePoliciesForScenario > 0 && (
              <ShieldCheck className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            )}
            {activePoliciesForScenario}
            {activePoliciesTotal !== activePoliciesForScenario && (
              <span className="text-[10px] text-slate-500">
                /{activePoliciesTotal}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Right: SDK Inspector / Run History / Engine Status */}
      <div className="flex shrink-0 items-center gap-2">
        {rightActionsSlot}

        <div
          title={engineTooltip}
          className="flex items-center gap-1.5 rounded border border-[#1E293B] bg-[#090D16] px-2 py-1"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
          <span className="font-mono text-[10px] font-medium tracking-wide text-slate-300">
            {statusLabel}
          </span>
          {isOnline && (
            <span className="hidden font-mono text-[10px] tabular-nums text-slate-500 2xl:inline">
              {connection.latencyMs}ms
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh engine health"
          title="Probe engine /healthz"
          className="flex h-7 w-7 items-center justify-center rounded border border-[#1E293B] bg-[#090D16] text-slate-400 transition-colors hover:border-[#334155] hover:text-slate-200 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
        </button>
      </div>
    </header>
  );
}

interface RoiMetricCellProps {
  label: string;
  value: string;
  delta: string | null;
  deltaTitle?: string;
  accent: "emerald" | "amber" | "muted";
}

function RoiMetricCell({
  label,
  value,
  delta,
  deltaTitle,
  accent,
}: RoiMetricCellProps) {
  const valueClass =
    accent === "emerald"
      ? "text-emerald-300"
      : accent === "amber"
        ? "text-amber-300"
        : "text-slate-200";

  return (
    <div className="flex items-center gap-1.5">
      <span className="font-mono text-[10px] tracking-wider text-slate-500">
        {label}
      </span>
      <span className={`font-mono text-[11px] font-medium tabular-nums ${valueClass}`}>
        {value}
      </span>
      {delta && (
        <span
          title={deltaTitle}
          className="rounded border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-emerald-300"
        >
          {delta}
        </span>
      )}
    </div>
  );
}
