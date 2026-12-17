"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  CheckCircle2,
  GitBranch,
  Loader2,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type { SnapshotFlowNode } from "@/lib/dagLayout";
import type { NodeStatus } from "@/lib/schemas";

interface StatusVisuals {
  borderClass: string;
  accentBarClass: string;
  dotClass: string;
  badgeClass: string;
  badgeLabel: string;
  cardOpacityClass: string;
  pulseDot?: boolean;
}

function getStatusVisuals(status: NodeStatus): StatusVisuals {
  switch (status) {
    case "promoted":
      return {
        borderClass:
          "border-emerald-500/65 shadow-[0_0_0_1px_rgba(16,185,129,0.18)]",
        accentBarClass: "bg-emerald-400",
        dotClass: "bg-emerald-400",
        badgeClass:
          "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
        badgeLabel: "PROMOTED",
        cardOpacityClass: "opacity-100",
      };
    case "breaker_tripped":
      return {
        borderClass:
          "border-red-500/75 shadow-[0_0_0_1px_rgba(239,68,68,0.22)]",
        accentBarClass: "bg-red-500",
        dotClass: "bg-red-500",
        badgeClass: "border-red-500/45 bg-red-500/15 text-red-300",
        badgeLabel: "BREAKER",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "fork_running":
      return {
        borderClass: "border-amber-500/65",
        accentBarClass: "bg-amber-400",
        dotClass: "bg-amber-400",
        badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
        badgeLabel: "FORKING",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "running":
      return {
        borderClass: "border-amber-500/60",
        accentBarClass: "bg-amber-400",
        dotClass: "bg-amber-400",
        badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
        badgeLabel: "RUNNING",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "rejected":
      return {
        borderClass: "border-dashed border-slate-700",
        accentBarClass: "bg-slate-600",
        dotClass: "bg-slate-500",
        badgeClass: "border-slate-700 bg-slate-800/70 text-slate-400",
        badgeLabel: "PRUNED",
        cardOpacityClass: "opacity-60 hover:opacity-90",
      };
    case "failed":
      return {
        borderClass: "border-rose-500/65",
        accentBarClass: "bg-rose-500",
        dotClass: "bg-rose-500",
        badgeClass: "border-rose-500/40 bg-rose-500/15 text-rose-300",
        badgeLabel: "FAILED",
        cardOpacityClass: "opacity-85",
      };
    case "healthy":
    default:
      return {
        borderClass: "border-[#1E293B] hover:border-[#334155]",
        accentBarClass: "bg-emerald-500/80",
        dotClass: "bg-emerald-500",
        badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
        badgeLabel: "OK",
        cardOpacityClass: "opacity-100",
      };
  }
}

function formatCostUsd(costUsd: number): string {
  if (costUsd === 0) return "$0.00";
  if (costUsd < 0.0001) return "<$0.0001";
  return `$${costUsd.toFixed(4)}`;
}

function formatLatencyMs(latencyMs: number): string {
  if (latencyMs < 1) return "<1ms";
  if (latencyMs >= 1000) return `${(latencyMs / 1000).toFixed(2)}s`;
  return `${Math.round(latencyMs)}ms`;
}

function StatusIcon({ status }: { status: NodeStatus }) {
  switch (status) {
    case "promoted":
      return <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />;
    case "breaker_tripped":
      return <ShieldAlert className="h-3 w-3 shrink-0 text-red-400" />;
    case "fork_running":
    case "running":
      return <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-400" />;
    case "rejected":
    case "failed":
      return <XCircle className="h-3 w-3 shrink-0 text-slate-400" />;
    case "healthy":
    default:
      return null;
  }
}

const HANDLE_CLASS =
  "!h-2 !w-2 !min-h-0 !min-w-0 !border !border-[#334155] !bg-[#0D1320] !opacity-0 group-hover:!opacity-70 transition-opacity";

function SnapshotNodeComponent({ data }: NodeProps<SnapshotFlowNode>) {
  const { node, breakerEvent, scorecard, isSelected, isRewindTarget } = data;
  const visuals = getStatusVisuals(node.status);
  const shortHash = node.content_hash.slice(0, 8);
  const isManual = node.branch_kind === "manual_fork";

  return (
    <div
      className={`group relative w-[252px] rounded-md border bg-[#0D1320] transition-all duration-150 ${visuals.borderClass} ${visuals.cardOpacityClass} ${
        isSelected
          ? "ring-2 ring-emerald-400/75 ring-offset-1 ring-offset-[#090D16]"
          : ""
      }`}
    >
      {/* Subtle 2px top status accent bar */}
      <div
        className={`h-[2px] w-full rounded-t-[5px] ${
          isManual && node.status === "healthy"
            ? "bg-violet-400/80"
            : visuals.accentBarClass
        }`}
      />

      {isRewindTarget && (
        <div className="pointer-events-none absolute -top-5 left-2 flex items-center gap-1 rounded border border-amber-500/35 bg-[#090D16] px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider text-amber-300">
          <RotateCcw className="h-2.5 w-2.5" />
          <span>REWIND TARGET</span>
        </div>
      )}

      <div className="px-3 py-2.5">
        {/* Header row: node label + status badge */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="relative flex h-2 w-2 shrink-0">
              {visuals.pulseDot && (
                <span
                  className={`cm-breaker-pulse absolute inline-flex h-full w-full rounded-full ${visuals.dotClass}`}
                />
              )}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${visuals.dotClass}`}
              />
            </span>
            <span
              title={node.label}
              className="truncate text-[12px] font-medium tracking-tight text-slate-100"
            >
              {node.label}
            </span>
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${visuals.badgeClass}`}
          >
            <StatusIcon status={node.status} />
            {visuals.badgeLabel}
          </span>
        </div>

        {/* Subheader row: role + model pill */}
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1 text-[11px] text-slate-400">
            {isManual && (
              <GitBranch className="h-3 w-3 shrink-0 text-violet-400" />
            )}
            <span className="truncate">{node.agent_role}</span>
          </div>
          <span
            title={node.model_id}
            className="max-w-[112px] shrink-0 truncate rounded border border-[#1E293B] bg-[#121A2B] px-1.5 py-0.5 font-mono text-[9px] text-slate-400"
          >
            {node.model_id}
          </span>
        </div>

        {/* Optional breaker or scorecard callout */}
        {breakerEvent && (
          <div className="mt-1.5 truncate rounded border border-red-500/25 bg-red-500/10 px-1.5 py-0.5 font-mono text-[10px] text-red-300">
            {breakerEvent.reason} · {breakerEvent.invariant_name}
          </div>
        )}
        {!breakerEvent && scorecard && (
          <div className="mt-1.5 flex items-center justify-between rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 font-mono text-[10px]">
            <span className="truncate text-slate-400">
              {scorecard.strategy_name}
            </span>
            <span
              className={`shrink-0 tabular-nums ${
                scorecard.outcome === "promoted"
                  ? "text-emerald-400"
                  : "text-slate-500"
              }`}
            >
              P={scorecard.pareto_score.toFixed(2)}
            </span>
          </div>
        )}

        {/* Telemetry footer: SHA-256 hash, latency, cost, retries */}
        <div className="mt-2 flex items-center justify-between border-t border-[#1E293B] pt-1.5 font-mono text-[10px] tabular-nums text-slate-500">
          <span title={`sha256:${node.content_hash}`} className="text-slate-400">
            #{shortHash}
          </span>
          <div className="flex items-center gap-2">
            <span>{formatLatencyMs(node.telemetry.latency_ms)}</span>
            <span>{formatCostUsd(node.telemetry.cost_usd)}</span>
            {node.telemetry.retries > 0 && (
              <span className="rounded bg-amber-500/15 px-1 text-[9px] text-amber-300">
                r{node.telemetry.retries}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Handles for sequential, rewind, fork, and promoted-merge routing */}
      <Handle
        id="left-target"
        type="target"
        position={Position.Left}
        className={HANDLE_CLASS}
      />
      <Handle
        id="right-source"
        type="source"
        position={Position.Right}
        className={HANDLE_CLASS}
      />
      <Handle
        id="right-target"
        type="target"
        position={Position.Right}
        className={HANDLE_CLASS}
      />
      <Handle
        id="top-source"
        type="source"
        position={Position.Top}
        className={HANDLE_CLASS}
      />
      <Handle
        id="top-target"
        type="target"
        position={Position.Top}
        className={HANDLE_CLASS}
      />
      <Handle
        id="bottom-source"
        type="source"
        position={Position.Bottom}
        className={HANDLE_CLASS}
      />
    </div>
  );
}

export const SnapshotNode = memo(SnapshotNodeComponent);
