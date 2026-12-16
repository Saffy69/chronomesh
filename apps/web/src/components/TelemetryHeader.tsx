"use client";

import { RefreshCw } from "lucide-react";
import type { HealthResponse } from "@/lib/schemas";

export type EngineConnectionState =
  | { status: "connecting" }
  | { status: "online"; health: HealthResponse; latencyMs: number }
  | { status: "offline"; error: string };

interface TelemetryHeaderProps {
  connection: EngineConnectionState;
  engineUrl: string;
  onRefresh: () => void;
  refreshing: boolean;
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
}: TelemetryHeaderProps) {
  const isOnline = connection.status === "online";
  const isDegraded = isOnline && connection.health.status !== "ok";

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
        ? "ENGINE OFFLINE"
        : isDegraded
          ? "DEGRADED"
          : "ENGINE ONLINE";

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#1E293B] bg-[#0D1320] px-4">
      <div className="flex items-center gap-3">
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

        <span className="h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

        <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
          Control Plane
        </span>

        {isOnline && (
          <span className="rounded border border-[#1E293B] bg-[#121A2B] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            v{connection.health.version}
          </span>
        )}
      </div>

      <div className="hidden items-center gap-5 md:flex">
        <MetricCell
          label="STORAGE"
          value={
            isOnline
              ? `SQLite ${connection.health.db_journal_mode.toUpperCase()}`
              : "—"
          }
          accent={isOnline && connection.health.db_connected ? "emerald" : "muted"}
        />
        <MetricCell
          label="FALLBACK"
          value={
            isOnline
              ? connection.health.deterministic_fallback_enabled
                ? "DETERMINISTIC"
                : "LIVE ONLY"
              : "—"
          }
          accent="muted"
        />
        <MetricCell
          label="RTT"
          value={isOnline ? `${connection.latencyMs}ms` : "—"}
          accent="muted"
        />
        <MetricCell
          label="UPTIME"
          value={isOnline ? formatUptime(connection.health.uptime_seconds) : "—"}
          accent="muted"
        />
      </div>

      <div className="flex items-center gap-2">
        <div
          title={
            connection.status === "offline"
              ? `${engineUrl}/healthz — ${connection.error}`
              : `${engineUrl}/healthz`
          }
          className="flex items-center gap-2 rounded border border-[#1E293B] bg-[#090D16] px-2.5 py-1"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
          <span className="font-mono text-[11px] font-medium tracking-wide text-slate-200">
            {statusLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh engine health"
          className="flex h-7 w-7 items-center justify-center rounded border border-[#1E293B] bg-[#090D16] text-slate-400 transition-colors hover:border-[#334155] hover:text-slate-200 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>
    </header>
  );
}

interface MetricCellProps {
  label: string;
  value: string;
  accent: "emerald" | "muted";
}

function MetricCell({ label, value, accent }: MetricCellProps) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="font-mono text-[10px] tracking-wider text-slate-500">
        {label}
      </span>
      <span
        className={`font-mono text-[11px] tabular-nums ${
          accent === "emerald" ? "text-emerald-400" : "text-slate-300"
        }`}
      >
        {value}
      </span>
    </div>
  );
}
