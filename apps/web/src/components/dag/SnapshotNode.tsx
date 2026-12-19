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
        borderClass: "border-[var(--emerald-border)]",
        accentBarClass: "bg-[var(--emerald)]",
        dotClass: "bg-[var(--emerald)]",
        badgeClass:
          "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]",
        badgeLabel: "PROMOTED",
        cardOpacityClass: "opacity-100",
      };
    case "breaker_tripped":
      return {
        borderClass: "border-[var(--crimson-border)]",
        accentBarClass: "bg-[var(--crimson)]",
        dotClass: "bg-[var(--crimson)]",
        badgeClass:
          "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]",
        badgeLabel: "BREAKER",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "fork_running":
      return {
        borderClass: "border-[var(--amber-border)]",
        accentBarClass: "bg-[var(--amber)]",
        dotClass: "bg-[var(--amber)]",
        badgeClass:
          "border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]",
        badgeLabel: "FORKING",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "running":
      return {
        borderClass: "border-[var(--cobalt-border)]",
        accentBarClass: "bg-[var(--cobalt)]",
        dotClass: "bg-[var(--cobalt)]",
        badgeClass:
          "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]",
        badgeLabel: "RUNNING",
        cardOpacityClass: "opacity-100",
        pulseDot: true,
      };
    case "rejected":
      return {
        borderClass: "border-dashed border-[var(--line-strong)]",
        accentBarClass: "bg-[var(--mute)]",
        dotClass: "bg-[var(--mute)]",
        badgeClass:
          "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]",
        badgeLabel: "PRUNED",
        cardOpacityClass: "opacity-72 hover:opacity-100",
      };
    case "failed":
      return {
        borderClass: "border-[var(--crimson-border)]",
        accentBarClass: "bg-[var(--crimson)]",
        dotClass: "bg-[var(--crimson)]",
        badgeClass:
          "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]",
        badgeLabel: "FAILED",
        cardOpacityClass: "opacity-92",
      };
    case "healthy":
    default:
      return {
        borderClass: "border-[var(--line)] hover:border-[var(--line-strong)]",
        accentBarClass: "bg-[var(--emerald)]",
        dotClass: "bg-[var(--emerald)]",
        badgeClass:
          "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]",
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
      return <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--emerald)]" />;
    case "breaker_tripped":
      return <ShieldAlert className="h-3 w-3 shrink-0 text-[var(--crimson)]" />;
    case "fork_running":
      return (
        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--amber)]" />
      );
    case "running":
      return (
        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--cobalt)]" />
      );
    case "rejected":
    case "failed":
      return <XCircle className="h-3 w-3 shrink-0 text-[var(--mute)]" />;
    case "healthy":
    default:
      return null;
  }
}

const HANDLE_CLASS =
  "!h-2 !w-2 !min-h-0 !min-w-0 !border !border-[var(--line-strong)] !bg-[var(--paper)] !opacity-0 group-hover:!opacity-80 transition-opacity";

function SnapshotNodeComponent({ data }: NodeProps<SnapshotFlowNode>) {
  const { node, breakerEvent, scorecard, isSelected, isRewindTarget } = data;
  const visuals = getStatusVisuals(node.status);
  const shortHash = node.content_hash.slice(0, 8);
  const isManual = node.branch_kind === "manual_fork";

  return (
    <div
      className={`group relative w-[256px] border bg-[var(--paper)] text-[var(--ink)] shadow-[var(--shadow-card)] transition-all duration-150 ${visuals.borderClass} ${visuals.cardOpacityClass} ${
        isSelected
          ? "ring-2 ring-[var(--cobalt)] ring-offset-2 ring-offset-[var(--canvas-bg)]"
          : ""
      }`}
    >
      {/* Crisp 2px top status accent bar */}
      <div
        className={`h-[2px] w-full ${
          isManual && node.status === "healthy"
            ? "bg-[var(--cobalt)]"
            : visuals.accentBarClass
        }`}
      />

      {isRewindTarget && (
        <div className="pointer-events-none absolute -top-5 left-2 flex items-center gap-1 border border-[var(--amber-border)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider text-[var(--amber)]">
          <RotateCcw className="h-2.5 w-2.5" />
          <span>REWIND TARGET</span>
        </div>
      )}

      <div className="px-3 py-2.5">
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
              className="truncate text-[12.5px] font-medium tracking-tight text-[var(--ink)]"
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

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1 text-[11px] text-[var(--mute)]">
            {isManual && (
              <GitBranch className="h-3 w-3 shrink-0 text-[var(--cobalt)]" />
            )}
            <span className="truncate">{node.agent_role}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span
              title={
                node.telemetry.execution_mode === "live_llm"
                  ? `Live LLM (${node.telemetry.llm_provider ?? "live"})`
                  : `Deterministic replay (${node.telemetry.llm_provider ?? "deterministic-fixture"})`
              }
              className={`border px-1 py-0.5 font-mono text-[8.5px] font-medium tracking-wider ${
                node.telemetry.execution_mode === "live_llm"
                  ? "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]"
              }`}
            >
              {node.telemetry.execution_mode === "live_llm" ? "LIVE" : "REPLAY"}
            </span>
            <span
              title={node.model_id}
              className="max-w-[94px] truncate border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)]"
            >
              {node.model_id}
            </span>
          </div>
        </div>

        {breakerEvent && (
          <div className="mt-1.5 truncate border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--crimson)]">
            {breakerEvent.reason} · {breakerEvent.invariant_name}
          </div>
        )}
        {!breakerEvent && scorecard && (
          <div className="mt-1.5 flex items-center justify-between border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px]">
            <span className="truncate text-[var(--body)]">
              {scorecard.strategy_name}
            </span>
            <span
              className={`shrink-0 font-semibold tabular-nums ${
                scorecard.outcome === "promoted"
                  ? "text-[var(--emerald)]"
                  : "text-[var(--mute)]"
              }`}
            >
              P={scorecard.pareto_score.toFixed(2)}
            </span>
          </div>
        )}

        <div className="mt-2 flex items-center justify-between border-t border-[var(--line)] pt-1.5 font-mono text-[10px] tabular-nums text-[var(--mute)]">
          <span
            title={`sha256:${node.content_hash}`}
            className="text-[var(--body)]"
          >
            #{shortHash}
          </span>
          <div className="flex items-center gap-2">
            <span>{formatLatencyMs(node.telemetry.latency_ms)}</span>
            <span>{formatCostUsd(node.telemetry.cost_usd)}</span>
            {node.telemetry.retries > 0 && (
              <span className="bg-[var(--amber-soft)] px-1 text-[9px] font-medium text-[var(--amber)]">
                r{node.telemetry.retries}
              </span>
            )}
          </div>
        </div>
      </div>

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
