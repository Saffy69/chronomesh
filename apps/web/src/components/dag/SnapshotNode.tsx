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
        borderClass: "border-[#86efac]",
        accentBarClass: "bg-[#15803d]",
        dotClass: "bg-[#15803d]",
        badgeClass: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
        badgeLabel: "PROMOTED",
        cardOpacityClass: "opacity-100",
      };
    case "breaker_tripped":
      return {
        borderClass: "border-[#fca5a5]",
        accentBarClass: "bg-[#dc2626]",
        dotClass: "bg-[#dc2626]",
        badgeClass: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
        badgeLabel: "BREAKER",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "fork_running":
      return {
        borderClass: "border-[#fcd34d]",
        accentBarClass: "bg-[#d97706]",
        dotClass: "bg-[#d97706]",
        badgeClass: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]",
        badgeLabel: "FORKING",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "running":
      return {
        borderClass: "border-[#93c5fd]",
        accentBarClass: "bg-[#2b8bf2]",
        dotClass: "bg-[#2b8bf2]",
        badgeClass: "border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]",
        badgeLabel: "RUNNING",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "rejected":
      return {
        borderClass: "border-dashed border-[#cfd1d6]",
        accentBarClass: "bg-[#94a3b8]",
        dotClass: "bg-[#94a3b8]",
        badgeClass: "border-[#e6e7ea] bg-[#f6f7f9] text-[#7b7f8a]",
        badgeLabel: "PRUNED",
        cardOpacityClass: "opacity-70 hover:opacity-100",
      };
    case "failed":
      return {
        borderClass: "border-[#fda4af]",
        accentBarClass: "bg-[#e11d48]",
        dotClass: "bg-[#e11d48]",
        badgeClass: "border-[#fecdd3] bg-[#fff1f2] text-[#be123c]",
        badgeLabel: "FAILED",
        cardOpacityClass: "opacity-90",
      };
    case "healthy":
    default:
      return {
        borderClass: "border-[#e6e7ea] hover:border-[#cfd1d6]",
        accentBarClass: "bg-[#15803d]",
        dotClass: "bg-[#15803d]",
        badgeClass: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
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
      return <CheckCircle2 className="h-3 w-3 shrink-0 text-[#15803d]" />;
    case "breaker_tripped":
      return <ShieldAlert className="h-3 w-3 shrink-0 text-[#dc2626]" />;
    case "fork_running":
      return <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#d97706]" />;
    case "running":
      return <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#2b8bf2]" />;
    case "rejected":
    case "failed":
      return <XCircle className="h-3 w-3 shrink-0 text-[#7b7f8a]" />;
    case "healthy":
    default:
      return null;
  }
}

const HANDLE_CLASS =
  "!h-2 !w-2 !min-h-0 !min-w-0 !border !border-[#cfd1d6] !bg-white !opacity-0 group-hover:!opacity-80 transition-opacity";

function SnapshotNodeComponent({ data }: NodeProps<SnapshotFlowNode>) {
  const { node, breakerEvent, scorecard, isSelected, isRewindTarget } = data;
  const visuals = getStatusVisuals(node.status);
  const shortHash = node.content_hash.slice(0, 8);
  const isManual = node.branch_kind === "manual_fork";

  return (
    <div
      className={`group relative w-[252px] border bg-white shadow-[0_8px_20px_-14px_rgba(20,22,28,0.18)] transition-all duration-150 ${visuals.borderClass} ${visuals.cardOpacityClass} ${
        isSelected
          ? "ring-2 ring-[#2b8bf2] ring-offset-2 ring-offset-[#f6f7f9]"
          : ""
      }`}
    >
      {/* Crisp 2px top status accent bar */}
      <div
        className={`h-[2px] w-full ${
          isManual && node.status === "healthy"
            ? "bg-[#2b8bf2]"
            : visuals.accentBarClass
        }`}
      />

      {isRewindTarget && (
        <div className="pointer-events-none absolute -top-5 left-2 flex items-center gap-1 border border-[#fde68a] bg-[#fffbeb] px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider text-[#b45309]">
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
              className="truncate text-[12.5px] font-medium tracking-tight text-[#14161c]"
            >
              {node.label}
            </span>
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1 border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${visuals.badgeClass}`}
          >
            <StatusIcon status={node.status} />
            {visuals.badgeLabel}
          </span>
        </div>

        {/* Subheader row: role + model pill */}
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1 text-[11px] text-[#7b7f8a]">
            {isManual && (
              <GitBranch className="h-3 w-3 shrink-0 text-[#2b8bf2]" />
            )}
            <span className="truncate">{node.agent_role}</span>
          </div>
          <span
            title={node.model_id}
            className="max-w-[112px] shrink-0 truncate border border-[#e6e7ea] bg-[#f6f7f9] px-1.5 py-0.5 font-mono text-[9px] text-[#555963]"
          >
            {node.model_id}
          </span>
        </div>

        {/* Optional breaker or scorecard callout */}
        {breakerEvent && (
          <div className="mt-1.5 truncate border border-[#fecaca] bg-[#fef2f2] px-1.5 py-0.5 font-mono text-[10px] text-[#b91c1c]">
            {breakerEvent.reason} · {breakerEvent.invariant_name}
          </div>
        )}
        {!breakerEvent && scorecard && (
          <div className="mt-1.5 flex items-center justify-between border border-[#e6e7ea] bg-[#f6f7f9] px-1.5 py-0.5 font-mono text-[10px]">
            <span className="truncate text-[#555963]">
              {scorecard.strategy_name}
            </span>
            <span
              className={`shrink-0 font-semibold tabular-nums ${
                scorecard.outcome === "promoted"
                  ? "text-[#15803d]"
                  : "text-[#7b7f8a]"
              }`}
            >
              P={scorecard.pareto_score.toFixed(2)}
            </span>
          </div>
        )}

        {/* Telemetry footer: SHA-256 hash, latency, cost, retries */}
        <div className="mt-2 flex items-center justify-between border-t border-[#e6e7ea] pt-1.5 font-mono text-[10px] tabular-nums text-[#7b7f8a]">
          <span title={`sha256:${node.content_hash}`} className="text-[#555963]">
            #{shortHash}
          </span>
          <div className="flex items-center gap-2">
            <span>{formatLatencyMs(node.telemetry.latency_ms)}</span>
            <span>{formatCostUsd(node.telemetry.cost_usd)}</span>
            {node.telemetry.retries > 0 && (
              <span className="bg-[#fffbeb] px-1 text-[9px] font-medium text-[#b45309]">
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
