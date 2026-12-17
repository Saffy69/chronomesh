"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  GitBranch,
  Hash,
  Loader2,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type { EngineConnectionState } from "@/components/TelemetryHeader";
import type {
  BreakerEvent,
  NodeStatus,
  SnapshotDiffEntry,
  StateSnapshot,
} from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

type PayloadViewMode = "diff" | "full" | "tool" | "messages";

interface StateDiffTabProps {
  connection: EngineConnectionState;
  engineUrl: string;
  forkEditorSlot?: ReactNode;
}

function formatJsonCompact(value: unknown): string {
  if (value === undefined) return "—";
  if (typeof value === "string") return JSON.stringify(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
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

function getStatusPillClasses(status: NodeStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "promoted":
      return {
        label: "PROMOTED",
        className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
      };
    case "breaker_tripped":
      return {
        label: "BREAKER TRIPPED",
        className: "border-red-500/45 bg-red-500/15 text-red-300",
      };
    case "fork_running":
      return {
        label: "FORKING",
        className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
      };
    case "running":
      return {
        label: "RUNNING",
        className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
      };
    case "rejected":
      return {
        label: "PRUNED",
        className: "border-slate-700 bg-slate-800/70 text-slate-400",
      };
    case "failed":
      return {
        label: "FAILED",
        className: "border-rose-500/40 bg-rose-500/15 text-rose-300",
      };
    case "healthy":
    default:
      return {
        label: "HEALTHY",
        className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      };
  }
}

function getDiffKindStyles(kind: SnapshotDiffEntry["kind"]): {
  badge: string;
  label: string;
  border: string;
} {
  switch (kind) {
    case "added":
      return {
        badge: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
        label: "ADDED",
        border: "border-emerald-500/25",
      };
    case "removed":
      return {
        badge: "border-red-500/35 bg-red-500/15 text-red-300",
        label: "REMOVED",
        border: "border-red-500/25",
      };
    case "changed":
    default:
      return {
        badge: "border-amber-500/35 bg-amber-500/15 text-amber-300",
        label: "CHANGED",
        border: "border-amber-500/25",
      };
  }
}

function CopyButton({
  value,
  label = "Copy",
}: {
  value: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(value).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      });
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={label}
      className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 font-mono text-[10px] text-slate-400 transition-colors hover:border-[#334155] hover:text-slate-200"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-400" />
          <span className="text-emerald-400">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

export function StateDiffTab({
  connection,
  engineUrl,
  forkEditorSlot,
}: StateDiffTabProps) {
  const runDetail = useRunStore((s) => s.runDetail);
  const selectedSnapshotDetail = useRunStore((s) => s.selectedSnapshotDetail);
  const isLoadingSnapshot = useRunStore((s) => s.isLoadingSnapshot);
  const selectSnapshot = useRunStore((s) => s.selectSnapshot);

  const [viewMode, setViewMode] = useState<PayloadViewMode>("diff");
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const snapshot = selectedSnapshotDetail?.snapshot ?? null;
  const parentSnapshotId = selectedSnapshotDetail?.parent_snapshot_id ?? null;
  const memoryDiff = selectedSnapshotDetail?.memory_diff ?? [];

  const matchingNode = snapshot
    ? runDetail?.nodes.find((n) => n.snapshot_id === snapshot.snapshot_id) ?? null
    : null;

  const breakerEvent: BreakerEvent | null = snapshot
    ? runDetail?.breaker_events.find(
        (b) => b.snapshot_id === snapshot.snapshot_id,
      ) ?? null
    : null;

  if (isLoadingSnapshot && !snapshot) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
        <span className="font-mono text-[11px]">Loading snapshot checkpoint…</span>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="space-y-4">
        <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/60 p-3.5">
          <h2 className="text-[12px] font-medium text-slate-200">
            State Time-Machine
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Select any snapshot node on the DAG canvas to inspect its immutable
            SHA-256 checkpoint, side-by-side memory delta, tool call arguments,
            or fork manually from that exact state.
          </p>
          <div className="mt-3 rounded border border-dashed border-[#1E293B] bg-[#090D16] px-3 py-5 text-center font-mono text-[11px] text-slate-500">
            No snapshot selected
          </div>
        </section>

        <EngineDiagnosticsCard
          connection={connection}
          engineUrl={engineUrl}
          expanded
          onToggle={() => setShowDiagnostics((v) => !v)}
        />
      </div>
    );
  }

  const statusPill = getStatusPillClasses(snapshot.status);
  const addedCount = memoryDiff.filter((d) => d.kind === "added").length;
  const changedCount = memoryDiff.filter((d) => d.kind === "changed").length;
  const removedCount = memoryDiff.filter((d) => d.kind === "removed").length;

  return (
    <div className="space-y-3.5">
      {/* Snapshot Identity & SHA-256 Header */}
      <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/70 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-slate-500">
                STEP {snapshot.step_index}
              </span>
              <span className="text-slate-700">·</span>
              <span className="truncate font-mono text-[10px] text-slate-400">
                {snapshot.node_id}
              </span>
            </div>
            <h2 className="mt-0.5 truncate text-[13px] font-semibold tracking-tight text-slate-100">
              {matchingNode?.label ?? snapshot.node_id}
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              {snapshot.agent_role}
            </p>
          </div>
          <span
            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${statusPill.className}`}
          >
            {statusPill.label}
          </span>
        </div>

        {/* Content-addressed SHA-256 Badge */}
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded border border-[#1E293B] bg-[#090D16] px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Hash className="h-3 w-3 shrink-0 text-emerald-400" />
            <span
              title={`sha256:${snapshot.content_hash}`}
              className="truncate font-mono text-[10px] text-emerald-300"
            >
              sha256:{snapshot.content_hash.slice(0, 16)}…
              {snapshot.content_hash.slice(-6)}
            </span>
          </div>
          <CopyButton value={snapshot.content_hash} label="SHA-256" />
        </div>

        {/* Branch & Parent Time-Travel Lineage */}
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          <div className="flex items-center justify-between gap-1 rounded border border-[#1E293B] bg-[#090D16]/70 px-2 py-1">
            <span className="flex items-center gap-1 text-slate-500">
              <GitBranch className="h-3 w-3 text-slate-400" />
              branch
            </span>
            <span
              title={snapshot.branch_id}
              className={`truncate ${
                snapshot.branch_kind === "manual_fork"
                  ? "text-violet-300"
                  : snapshot.branch_kind === "counterfactual"
                    ? "text-amber-300"
                    : "text-slate-200"
              }`}
            >
              {snapshot.branch_id}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 rounded border border-[#1E293B] bg-[#090D16]/70 px-2 py-1">
            <span className="text-slate-500">model</span>
            <span
              title={snapshot.model_id}
              className="truncate text-slate-200"
            >
              {snapshot.model_id}
            </span>
          </div>
        </div>

        {parentSnapshotId && (
          <button
            type="button"
            onClick={() => {
              void selectSnapshot(parentSnapshotId);
            }}
            className="mt-2 flex w-full items-center justify-between rounded border border-[#1E293B] bg-[#090D16]/70 px-2.5 py-1.5 font-mono text-[10px] text-slate-400 transition-colors hover:border-[#334155] hover:bg-[#090D16] hover:text-slate-200"
          >
            <span className="flex items-center gap-1.5">
              <ArrowLeft className="h-3 w-3 text-amber-400" />
              Jump to parent snapshot
            </span>
            <span className="truncate text-slate-300">
              {parentSnapshotId.slice(0, 14)}…
            </span>
          </button>
        )}

        {/* Telemetry Strip */}
        <div className="mt-2.5 grid grid-cols-4 gap-1.5 border-t border-[#1E293B] pt-2.5 font-mono tabular-nums">
          <TelemetryCell
            label="Latency"
            value={formatLatencyMs(snapshot.telemetry.latency_ms)}
          />
          <TelemetryCell
            label="Cost"
            value={formatCostUsd(snapshot.telemetry.cost_usd)}
          />
          <TelemetryCell
            label="Tokens"
            value={`${snapshot.telemetry.input_tokens + snapshot.telemetry.output_tokens}`}
            title={`In: ${snapshot.telemetry.input_tokens} / Out: ${snapshot.telemetry.output_tokens}`}
          />
          <TelemetryCell
            label="Retries"
            value={String(snapshot.telemetry.retries)}
            accent={snapshot.telemetry.retries > 0 ? "amber" : undefined}
          />
        </div>
      </section>

      {/* Breaker Diagnostic Card */}
      {breakerEvent && <BreakerDiagnosticCard event={breakerEvent} />}

      {/* Error Message Fallback (when failed without breaker event) */}
      {!breakerEvent && snapshot.error_message && (
        <section className="rounded-md border border-red-500/35 bg-red-500/10 p-3">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-red-300">
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Execution Error</span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-red-200">
            {snapshot.error_message}
          </p>
        </section>
      )}

      {/* Manual Fork Editor Slot (Phase 6) */}
      {forkEditorSlot}

      {/* Payload / Diff Inspector */}
      <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded border border-[#1E293B] bg-[#090D16] p-0.5 font-mono text-[10px]">
            <ModeButton
              active={viewMode === "diff"}
              onClick={() => setViewMode("diff")}
              label={`Diff (${memoryDiff.length})`}
            />
            <ModeButton
              active={viewMode === "full"}
              onClick={() => setViewMode("full")}
              label="State"
            />
            <ModeButton
              active={viewMode === "tool"}
              onClick={() => setViewMode("tool")}
              label="Tool I/O"
            />
            <ModeButton
              active={viewMode === "messages"}
              onClick={() => setViewMode("messages")}
              label={`Msgs (${snapshot.messages.length})`}
            />
          </div>

          {viewMode === "diff" && memoryDiff.length > 0 && (
            <div className="flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
              {addedCount > 0 && (
                <span className="text-emerald-400">+{addedCount}</span>
              )}
              {changedCount > 0 && (
                <span className="text-amber-300">~{changedCount}</span>
              )}
              {removedCount > 0 && (
                <span className="text-red-400">-{removedCount}</span>
              )}
            </div>
          )}
        </div>

        <div className="mt-3">
          {viewMode === "diff" && (
            <MemoryDiffView
              entries={memoryDiff}
              hasParent={parentSnapshotId !== null}
              onShowFullState={() => setViewMode("full")}
            />
          )}
          {viewMode === "full" && <FullStateView snapshot={snapshot} />}
          {viewMode === "tool" && <ToolIoView snapshot={snapshot} />}
          {viewMode === "messages" && <MessagesView snapshot={snapshot} />}
        </div>
      </section>

      {/* Collapsible Engine Diagnostics */}
      <EngineDiagnosticsCard
        connection={connection}
        engineUrl={engineUrl}
        expanded={showDiagnostics}
        onToggle={() => setShowDiagnostics((v) => !v)}
      />
    </div>
  );
}

function TelemetryCell({
  label,
  value,
  title,
  accent,
}: {
  label: string;
  value: string;
  title?: string;
  accent?: "amber";
}) {
  return (
    <div
      title={title}
      className="rounded border border-[#1E293B] bg-[#090D16]/70 px-2 py-1"
    >
      <div className="text-[9px] uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div
        className={`mt-0.5 truncate text-[11px] font-medium ${
          accent === "amber" ? "text-amber-300" : "text-slate-200"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded px-2 py-1 transition-colors ${
        active
          ? "bg-[#121A2B] text-slate-100"
          : "text-slate-500 hover:text-slate-300"
      }`}
    >
      {label}
    </button>
  );
}

function BreakerDiagnosticCard({ event }: { event: BreakerEvent }) {
  return (
    <section className="rounded-md border border-red-500/45 bg-red-950/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-red-300">
          <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
          <span>Circuit Breaker Halted</span>
        </div>
        <span className="rounded border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 font-mono text-[9px] text-red-200">
          rewind -{event.recommended_rewind_depth}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
        <span className="rounded border border-red-500/30 bg-[#090D16] px-1.5 py-0.5 text-red-300">
          {event.reason}
        </span>
        <span className="rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 text-slate-300">
          {event.invariant_name}
        </span>
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-red-100/90">
        {event.diagnostic_summary}
      </p>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded border border-red-500/25 bg-[#090D16] p-2">
          <div className="font-mono text-[9px] uppercase tracking-wider text-red-400">
            Observed
          </div>
          <pre className="mt-1 max-h-28 overflow-auto font-mono text-[10px] leading-snug text-red-200/90">
            {formatJsonCompact(event.observed_value)}
          </pre>
        </div>
        <div className="min-w-0 rounded border border-emerald-500/25 bg-[#090D16] p-2">
          <div className="font-mono text-[9px] uppercase tracking-wider text-emerald-400">
            Expected Contract
          </div>
          <pre className="mt-1 max-h-28 overflow-auto font-mono text-[10px] leading-snug text-emerald-200/90">
            {formatJsonCompact(event.expected_contract)}
          </pre>
        </div>
      </div>
    </section>
  );
}

function MemoryDiffView({
  entries,
  hasParent,
  onShowFullState,
}: {
  entries: SnapshotDiffEntry[];
  hasParent: boolean;
  onShowFullState: () => void;
}) {
  if (entries.length === 0) {
    return (
      <div className="rounded border border-dashed border-[#1E293B] bg-[#090D16] px-3 py-4 text-center">
        <p className="font-mono text-[11px] text-slate-400">
          {hasParent
            ? "No memory keys changed relative to parent snapshot."
            : "Root checkpoint — no parent snapshot to diff against."}
        </p>
        <button
          type="button"
          onClick={onShowFullState}
          className="mt-2 rounded border border-[#1E293B] bg-[#121A2B] px-2.5 py-1 font-mono text-[10px] text-slate-300 transition-colors hover:border-[#334155] hover:text-slate-100"
        >
          Inspect full memory_state JSON
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {entries.map((entry) => {
        const styles = getDiffKindStyles(entry.kind);
        return (
          <div
            key={`${entry.kind}:${entry.path}`}
            className={`overflow-hidden rounded border bg-[#090D16] ${styles.border}`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] bg-[#0D1320] px-2.5 py-1.5">
              <span
                title={entry.path}
                className="truncate font-mono text-[11px] font-medium text-slate-200"
              >
                {entry.path}
              </span>
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${styles.badge}`}
              >
                {styles.label}
              </span>
            </div>

            <div className="grid grid-cols-2 divide-x divide-[#1E293B]">
              <div className="min-w-0 p-2">
                <div className="font-mono text-[9px] uppercase tracking-wider text-slate-500">
                  Before
                </div>
                <pre
                  className={`mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug ${
                    entry.kind === "removed"
                      ? "text-red-300"
                      : entry.kind === "added"
                        ? "text-slate-600"
                        : "text-slate-400"
                  }`}
                >
                  {entry.kind === "added"
                    ? "∅"
                    : formatJsonCompact(entry.before)}
                </pre>
              </div>

              <div className="min-w-0 p-2">
                <div className="font-mono text-[9px] uppercase tracking-wider text-slate-500">
                  After
                </div>
                <pre
                  className={`mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug ${
                    entry.kind === "added"
                      ? "text-emerald-300"
                      : entry.kind === "changed"
                        ? "text-amber-200"
                        : "text-slate-600"
                  }`}
                >
                  {entry.kind === "removed"
                    ? "∅"
                    : formatJsonCompact(entry.after)}
                </pre>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FullStateView({ snapshot }: { snapshot: StateSnapshot }) {
  const formatted = formatJsonCompact(snapshot.memory_state);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] text-slate-400">
          memory_state ({Object.keys(snapshot.memory_state).length} keys)
        </span>
        <CopyButton value={formatted} label="Copy JSON" />
      </div>
      <pre className="max-h-72 overflow-auto rounded border border-[#1E293B] bg-[#090D16] p-2.5 font-mono text-[10px] leading-relaxed text-slate-200">
        {formatted}
      </pre>
    </div>
  );
}

function ToolIoView({ snapshot }: { snapshot: StateSnapshot }) {
  const { tool_call, tool_result } = snapshot;

  if (!tool_call && !tool_result) {
    return (
      <div className="rounded border border-dashed border-[#1E293B] bg-[#090D16] px-3 py-4 text-center font-mono text-[11px] text-slate-500">
        No tool invocation recorded on this step.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tool_call && (
        <div className="space-y-2 rounded border border-[#1E293B] bg-[#090D16] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-slate-200">
              <Wrench className="h-3.5 w-3.5 text-emerald-400" />
              <span>{tool_call.tool_name}</span>
            </div>
            {tool_call.applied_policy_ids.length > 0 && (
              <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                {tool_call.applied_policy_ids.length} policy patched
              </span>
            )}
          </div>

          {tool_call.applied_policy_ids.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tool_call.applied_policy_ids.map((id) => (
                <span
                  key={id}
                  className="rounded border border-[#1E293B] bg-[#121A2B] px-1.5 py-0.5 font-mono text-[9px] text-slate-300"
                >
                  {id}
                </span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 rounded border border-[#1E293B] bg-[#0D1320] p-2">
              <div className="font-mono text-[9px] uppercase tracking-wider text-slate-500">
                raw_args
              </div>
              <pre className="mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-slate-300">
                {formatJsonCompact(tool_call.raw_args)}
              </pre>
            </div>
            <div className="min-w-0 rounded border border-[#1E293B] bg-[#0D1320] p-2">
              <div className="font-mono text-[9px] uppercase tracking-wider text-emerald-400">
                normalized_args
              </div>
              <pre className="mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-emerald-200">
                {formatJsonCompact(tool_call.normalized_args)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {tool_result && (
        <div className="space-y-1.5 rounded border border-[#1E293B] bg-[#090D16] p-2.5">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="uppercase tracking-wider text-slate-400">
              tool_result
            </span>
            <div className="flex items-center gap-2">
              <span className="text-slate-500">
                {formatLatencyMs(tool_result.latency_ms)}
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 text-[9px] ${
                  tool_result.ok
                    ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                    : "border-red-500/40 bg-red-500/15 text-red-300"
                }`}
              >
                HTTP {tool_result.status_code}
              </span>
            </div>
          </div>

          {tool_result.error_message && (
            <p className="rounded border border-red-500/30 bg-red-500/10 px-2 py-1 font-mono text-[10px] text-red-200">
              {tool_result.error_type ? `${tool_result.error_type}: ` : ""}
              {tool_result.error_message}
            </p>
          )}

          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-[#1E293B] bg-[#0D1320] p-2 font-mono text-[10px] text-slate-300">
            {formatJsonCompact(tool_result.payload)}
          </pre>
        </div>
      )}
    </div>
  );
}

function MessagesView({ snapshot }: { snapshot: StateSnapshot }) {
  if (snapshot.messages.length === 0) {
    return (
      <div className="rounded border border-dashed border-[#1E293B] bg-[#090D16] px-3 py-4 text-center font-mono text-[11px] text-slate-500">
        No messages stored on this checkpoint.
      </div>
    );
  }

  return (
    <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
      {snapshot.messages.map((msg, idx) => {
        const role =
          typeof msg.role === "string" ? msg.role : `msg_${idx + 1}`;
        const content =
          typeof msg.content === "string"
            ? msg.content
            : formatJsonCompact(msg);
        return (
          <div
            key={idx}
            className="rounded border border-[#1E293B] bg-[#090D16] p-2"
          >
            <div className="font-mono text-[9px] uppercase tracking-wider text-slate-400">
              {role}
            </div>
            <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-slate-300">
              {content}
            </pre>
          </div>
        );
      })}
    </div>
  );
}

function EngineDiagnosticsCard({
  connection,
  engineUrl,
  expanded,
  onToggle,
}: {
  connection: EngineConnectionState;
  engineUrl: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/40">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between px-3 py-2 text-left"
      >
        <div className="flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
          )}
          <span className="text-[11px] font-medium text-slate-300">
            Engine Diagnostics
          </span>
        </div>
        <span
          className={`font-mono text-[10px] ${
            connection.status === "online"
              ? "text-emerald-400"
              : connection.status === "connecting"
                ? "text-amber-400"
                : "text-red-400"
          }`}
        >
          {connection.status}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[#1E293B] px-3 py-2.5">
          <p className="mb-2 font-mono text-[10px] text-slate-500">
            {engineUrl}/healthz
          </p>
          {connection.status === "online" ? (
            <dl className="divide-y divide-[#1E293B] font-mono text-[10px]">
              <DiagRow label="service" value={connection.health.service} />
              <DiagRow label="env" value={connection.health.env} />
              <DiagRow
                label="db_journal_mode"
                value={connection.health.db_journal_mode}
                highlight="emerald"
              />
              <DiagRow
                label="db_connected"
                value={String(connection.health.db_connected)}
                highlight={
                  connection.health.db_connected ? "emerald" : "crimson"
                }
              />
              <DiagRow
                label="fallback_enabled"
                value={String(connection.health.deterministic_fallback_enabled)}
              />
            </dl>
          ) : connection.status === "connecting" ? (
            <p className="font-mono text-[10px] text-amber-400">
              Probing engine /healthz…
            </p>
          ) : (
            <div className="space-y-1">
              <p className="font-mono text-[10px] text-red-400">
                Unable to reach engine
              </p>
              <p className="font-mono text-[10px] break-all text-slate-500">
                {connection.error}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function DiagRow({
  label,
  value,
  highlight,
}: {
  label: string;
  value: string;
  highlight?: "emerald" | "crimson";
}) {
  const valueColor =
    highlight === "emerald"
      ? "text-emerald-400"
      : highlight === "crimson"
        ? "text-red-400"
        : "text-slate-300";

  return (
    <div className="flex items-center justify-between py-1">
      <dt className="text-slate-500">{label}</dt>
      <dd className={`tabular-nums ${valueColor}`}>{value}</dd>
    </div>
  );
}
