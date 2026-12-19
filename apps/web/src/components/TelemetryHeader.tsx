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
      ? "bg-[var(--amber)]"
      : connection.status === "offline"
        ? "bg-[var(--crimson)]"
        : isDegraded
          ? "bg-[var(--amber)]"
          : "bg-[var(--emerald)]";

  const statusLabel =
    connection.status === "connecting"
      ? "CONNECTING"
      : connection.status === "offline"
        ? "OFFLINE"
        : isDegraded
          ? "DEGRADED"
          : "ONLINE";

  const isLiveLlm = isOnline && connection.health.llm_mode === "live_llm";
  const activeProviderLabel = isOnline
    ? connection.health.active_llm_provider ?? "deterministic-fixture"
    : "unknown";
  const activeModelLabel = isOnline
    ? connection.health.active_llm_model ?? "gemini-2.5-flash"
    : "gemini-2.5-flash";

  const engineTooltip =
    connection.status === "online"
      ? `${engineUrl}/healthz · SQLite ${connection.health.db_journal_mode.toUpperCase()} · ${isLiveLlm ? `Live LLM (${activeProviderLabel} / ${activeModelLabel})` : "Deterministic Replay Mode (RecordedFixtureProvider)"} · RTT ${connection.latencyMs}ms · Uptime ${formatUptime(connection.health.uptime_seconds)}`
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
    <header className="flex min-h-[52px] shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--paper)] px-4 py-2 lg:flex-nowrap">
      {/* Left: Brand Identity */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex items-center gap-2">
          <svg
            width="14"
            height="14"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            className="shrink-0 text-[var(--cobalt)]"
          >
            <path
              d="M3 15V9.5C3 5.91 5.91 3 9.5 3H15"
              stroke="currentColor"
              strokeWidth="3.4"
              strokeLinecap="square"
            />
          </svg>
          <span className="text-[14px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
            ChronoMesh
          </span>
        </div>

        <span
          className="hidden h-3.5 w-px bg-[var(--line)] xl:inline-block"
          aria-hidden="true"
        />

        <span className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--mute)] xl:inline">
          Control Plane
        </span>

        {isOnline && (
          <span className="hidden border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--mute)] 2xl:inline">
            v{connection.health.version}
          </span>
        )}
      </div>

      {/* Center: Live Telemetry ROI Bar */}
      <div
        aria-label="Live self-healing ROI telemetry"
        className="hidden min-w-0 items-center gap-2.5 lg:flex xl:gap-4"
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

        <span className="h-3.5 w-px bg-[var(--line)]" aria-hidden="true" />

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

        <span className="h-3.5 w-px bg-[var(--line)]" aria-hidden="true" />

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

        <span className="h-3.5 w-px bg-[var(--line)]" aria-hidden="true" />

        <div
          title={`${activePoliciesForScenario} enabled for current scenario · ${activePoliciesTotal} enabled across all scenarios`}
          className="flex items-center gap-1.5"
        >
          <span className="font-mono text-[10px] tracking-wider text-[var(--mute)]">
            POLICIES
          </span>
          <span
            className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
              activePoliciesForScenario > 0
                ? "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
                : "border-[var(--line)] bg-[var(--surface)] text-[var(--body)]"
            }`}
          >
            {activePoliciesForScenario > 0 && (
              <ShieldCheck
                className="h-3 w-3 text-[var(--emerald)]"
                aria-hidden="true"
              />
            )}
            {activePoliciesForScenario}
            {activePoliciesTotal !== activePoliciesForScenario && (
              <span className="text-[10px] text-[var(--mute)]">
                /{activePoliciesTotal}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Right: Actions + Execution Mode + Engine Health Status */}
      <div className="flex shrink-0 items-center gap-2">
        {rightActionsSlot}

        {isOnline && (
          <div
            title={
              isLiveLlm
                ? `Live LLM inference active via ${activeProviderLabel} (${activeModelLabel}). Budget remaining: $${(connection.health.daily_budget_remaining_usd ?? 5).toFixed(2)}.`
                : connection.health.budget_fallback_active
                  ? "Daily USD budget cap reached — automatically serving Deterministic Replay fixtures."
                  : "No live LLM API key configured on engine — running in Deterministic Replay mode (set CHRONOMESH_GEMINI_API_KEY or CHRONOMESH_OPENAI_API_KEY for live inference)."
            }
            className={`flex items-center gap-1.5 border px-2 py-1 font-mono text-[10px] font-medium tracking-wide ${
              isLiveLlm
                ? "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
                : "border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isLiveLlm ? "bg-[var(--emerald)]" : "bg-[var(--amber)]"
              }`}
            />
            <span>
              {isLiveLlm
                ? `LIVE LLM · ${activeModelLabel}`
                : "REPLAY MODE"}
            </span>
          </div>
        )}

        <div
          title={engineTooltip}
          className="flex items-center gap-1.5 border border-[var(--line)] bg-[var(--surface)] px-2 py-1"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
          <span className="font-mono text-[10px] font-medium tracking-wide text-[var(--ink)]">
            {statusLabel}
          </span>
          {isOnline && (
            <span className="hidden font-mono text-[10px] tabular-nums text-[var(--mute)] 2xl:inline">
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
          className="flex h-7 w-7 cursor-pointer items-center justify-center border border-[var(--line)] bg-[var(--paper)] text-[var(--mute)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)] disabled:opacity-50"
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
      ? "text-[var(--emerald)]"
      : accent === "amber"
        ? "text-[var(--amber)]"
        : "text-[var(--ink)]";

  return (
    <div className="flex items-center gap-1.5">
      <span className="font-mono text-[10px] tracking-wider text-[var(--mute)]">
        {label}
      </span>
      <span
        className={`font-mono text-[11px] font-semibold tabular-nums ${valueClass}`}
      >
        {value}
      </span>
      {delta && (
        <span
          title={deltaTitle}
          className="border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--emerald)]"
        >
          {delta}
        </span>
      )}
    </div>
  );
}
