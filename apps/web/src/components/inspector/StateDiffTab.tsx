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
        className: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
      };
    case "breaker_tripped":
      return {
        label: "BREAKER TRIPPED",
        className: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
      };
    case "fork_running":
      return {
        label: "FORKING",
        className: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]",
      };
    case "running":
      return {
        label: "RUNNING",
        className: "border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]",
      };
    case "rejected":
      return {
        label: "PRUNED",
        className: "border-[#e6e7ea] bg-[#f6f7f9] text-[#7b7f8a]",
      };
    case "failed":
      return {
        label: "FAILED",
        className: "border-[#fecdd3] bg-[#fff1f2] text-[#be123c]",
      };
    case "healthy":
    default:
      return {
        label: "HEALTHY",
        className: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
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
        badge: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
        label: "ADDED",
        border: "border-[#bbf7d0]",
      };
    case "removed":
      return {
        badge: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
        label: "REMOVED",
        border: "border-[#fecaca]",
      };
    case "changed":
    default:
      return {
        badge: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]",
        label: "CHANGED",
        border: "border-[#fde68a]",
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
      className="inline-flex cursor-pointer items-center gap-1 border border-[#e6e7ea] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#555963] transition-colors hover:border-[#cfd1d6] hover:text-[#14161c]"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[#15803d]" />
          <span className="text-[#15803d]">Copied</span>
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
      <div className="flex flex-col items-center justify-center gap-2 py-12 text-[#7b7f8a]">
        <Loader2 className="h-4 w-4 animate-spin text-[#2b8bf2]" />
        <span className="font-mono text-[11px]">Loading snapshot checkpoint…</span>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="space-y-4">
        <section className="border border-[#e6e7ea] bg-[#f6f7f9] p-3.5">
          <h2 className="text-[13px] font-medium text-[#14161c]">
            State Time-Machine
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-[#555963]">
            Select any snapshot node on the DAG canvas to inspect its immutable
            SHA-256 checkpoint, side-by-side memory delta, tool call arguments,
            or fork manually from that exact state.
          </p>
          <div className="mt-3 border border-dashed border-[#cfd1d6] bg-white px-3 py-5 text-center font-mono text-[11px] text-[#7b7f8a]">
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
      <section className="border border-[#e6e7ea] bg-[#f6f7f9] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-[#7b7f8a]">
                STEP {snapshot.step_index}
              </span>
              <span className="text-[#cfd1d6]">·</span>
              <span className="truncate font-mono text-[10px] text-[#555963]">
                {snapshot.node_id}
              </span>
            </div>
            <h2 className="mt-0.5 truncate text-[14px] font-semibold tracking-tight text-[#14161c]">
              {matchingNode?.label ?? snapshot.node_id}
            </h2>
            <p className="mt-0.5 truncate text-[12px] text-[#555963]">
              {snapshot.agent_role}
            </p>
          </div>
          <span
            className={`shrink-0 border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${statusPill.className}`}
          >
            {statusPill.label}
          </span>
        </div>

        {/* Content-addressed SHA-256 Badge */}
        <div className="mt-2.5 flex items-center justify-between gap-2 border border-[#e6e7ea] bg-white px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Hash className="h-3 w-3 shrink-0 text-[#2b8bf2]" />
            <span
              title={`sha256:${snapshot.content_hash}`}
              className="truncate font-mono text-[10px] text-[#14161c]"
            >
              sha256:{snapshot.content_hash.slice(0, 16)}…
              {snapshot.content_hash.slice(-6)}
            </span>
          </div>
          <CopyButton value={snapshot.content_hash} label="SHA-256" />
        </div>

        {/* Branch & Parent Time-Travel Lineage */}
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          <div className="flex items-center justify-between gap-1 border border-[#e6e7ea] bg-white px-2 py-1">
            <span className="flex items-center gap-1 text-[#7b7f8a]">
              <GitBranch className="h-3 w-3 text-[#7b7f8a]" />
              branch
            </span>
            <span
              title={snapshot.branch_id}
              className={`truncate font-medium ${
                snapshot.branch_kind === "manual_fork"
                  ? "text-[#2b8bf2]"
                  : snapshot.branch_kind === "counterfactual"
                    ? "text-[#b45309]"
                    : "text-[#14161c]"
              }`}
            >
              {snapshot.branch_id}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 border border-[#e6e7ea] bg-white px-2 py-1">
            <span className="text-[#7b7f8a]">model</span>
            <span
              title={snapshot.model_id}
              className="truncate text-[#14161c]"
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
            className="mt-2 flex w-full cursor-pointer items-center justify-between border border-[#e6e7ea] bg-white px-2.5 py-1.5 font-mono text-[10px] text-[#555963] transition-colors hover:border-[#2b8bf2] hover:text-[#14161c]"
          >
            <span className="flex items-center gap-1.5">
              <ArrowLeft className="h-3 w-3 text-[#2b8bf2]" />
              Jump to parent snapshot
            </span>
            <span className="truncate text-[#14161c]">
              {parentSnapshotId.slice(0, 14)}…
            </span>
          </button>
        )}

        {/* Telemetry Strip */}
        <div className="mt-2.5 grid grid-cols-4 gap-1.5 border-t border-[#e6e7ea] pt-2.5 font-mono tabular-nums">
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

      {/* Error Message Fallback */}
      {!breakerEvent && snapshot.error_message && (
        <section className="border border-[#fecaca] bg-[#fef2f2] p-3">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#b91c1c]">
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Execution Error</span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-[#991b1b]">
            {snapshot.error_message}
          </p>
        </section>
      )}

      {/* Manual Fork Editor Slot */}
      {forkEditorSlot}

      {/* Payload / Diff Inspector */}
      <section className="border border-[#e6e7ea] bg-[#f6f7f9] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 border border-[#e6e7ea] bg-white p-0.5 font-mono text-[10px]">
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
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium tabular-nums">
              {addedCount > 0 && (
                <span className="text-[#15803d]">+{addedCount}</span>
              )}
              {changedCount > 0 && (
                <span className="text-[#b45309]">~{changedCount}</span>
              )}
              {removedCount > 0 && (
                <span className="text-[#b91c1c]">-{removedCount}</span>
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
      className="border border-[#e6e7ea] bg-white px-2 py-1"
    >
      <div className="text-[9px] uppercase tracking-wider text-[#7b7f8a]">
        {label}
      </div>
      <div
        className={`mt-0.5 truncate text-[11px] font-semibold ${
          accent === "amber" ? "text-[#b45309]" : "text-[#14161c]"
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
      className={`cursor-pointer px-2 py-1 transition-colors ${
        active
          ? "bg-[#2b8bf2] text-white"
          : "text-[#555963] hover:text-[#14161c]"
      }`}
    >
      {label}
    </button>
  );
}

function BreakerDiagnosticCard({ event }: { event: BreakerEvent }) {
  return (
    <section className="border border-[#fca5a5] bg-[#fef2f2] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#b91c1c]">
          <ShieldAlert className="h-3.5 w-3.5 text-[#dc2626]" />
          <span>Circuit Breaker Halted</span>
        </div>
        <span className="border border-[#fecaca] bg-white px-1.5 py-0.5 font-mono text-[9px] font-medium text-[#b91c1c]">
          rewind -{event.recommended_rewind_depth}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
        <span className="border border-[#fecaca] bg-white px-1.5 py-0.5 text-[#b91c1c]">
          {event.reason}
        </span>
        <span className="border border-[#e6e7ea] bg-white px-1.5 py-0.5 text-[#14161c]">
          {event.invariant_name}
        </span>
      </div>

      <p className="mt-2 text-[12px] leading-relaxed text-[#7f1d1d]">
        {event.diagnostic_summary}
      </p>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="min-w-0 border border-[#fecaca] bg-white p-2">
          <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#b91c1c]">
            Observed
          </div>
          <pre className="mt-1 max-h-28 overflow-auto font-mono text-[10px] leading-snug text-[#991b1b]">
            {formatJsonCompact(event.observed_value)}
          </pre>
        </div>
        <div className="min-w-0 border border-[#bbf7d0] bg-white p-2">
          <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#15803d]">
            Expected Contract
          </div>
          <pre className="mt-1 max-h-28 overflow-auto font-mono text-[10px] leading-snug text-[#14532d]">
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
      <div className="border border-dashed border-[#cfd1d6] bg-white px-3 py-4 text-center">
        <p className="font-mono text-[11px] text-[#555963]">
          {hasParent
            ? "No memory keys changed relative to parent snapshot."
            : "Root checkpoint — no parent snapshot to diff against."}
        </p>
        <button
          type="button"
          onClick={onShowFullState}
          className="mt-2 cursor-pointer border border-[#e6e7ea] bg-[#f6f7f9] px-2.5 py-1 font-mono text-[10px] text-[#14161c] transition-colors hover:border-[#2b8bf2] hover:text-[#2b8bf2]"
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
            className={`overflow-hidden border bg-white ${styles.border}`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#e6e7ea] bg-[#f6f7f9] px-2.5 py-1.5">
              <span
                title={entry.path}
                className="truncate font-mono text-[11px] font-medium text-[#14161c]"
              >
                {entry.path}
              </span>
              <span
                className={`shrink-0 border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${styles.badge}`}
              >
                {styles.label}
              </span>
            </div>

            <div className="grid grid-cols-2 divide-x divide-[#e6e7ea]">
              <div className="min-w-0 p-2">
                <div className="font-mono text-[9px] uppercase tracking-wider text-[#7b7f8a]">
                  Before
                </div>
                <pre
                  className={`mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug ${
                    entry.kind === "removed"
                      ? "text-[#b91c1c]"
                      : entry.kind === "added"
                        ? "text-[#b0b4be]"
                        : "text-[#555963]"
                  }`}
                >
                  {entry.kind === "added"
                    ? "∅"
                    : formatJsonCompact(entry.before)}
                </pre>
              </div>

              <div className="min-w-0 p-2">
                <div className="font-mono text-[9px] uppercase tracking-wider text-[#7b7f8a]">
                  After
                </div>
                <pre
                  className={`mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug ${
                    entry.kind === "added"
                      ? "text-[#15803d]"
                      : entry.kind === "changed"
                        ? "text-[#b45309]"
                        : "text-[#b0b4be]"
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
        <span className="font-mono text-[10px] text-[#555963]">
          memory_state ({Object.keys(snapshot.memory_state).length} keys)
        </span>
        <CopyButton value={formatted} label="Copy JSON" />
      </div>
      <pre className="max-h-72 overflow-auto border border-[#e6e7ea] bg-white p-2.5 font-mono text-[10px] leading-relaxed text-[#14161c]">
        {formatted}
      </pre>
    </div>
  );
}

function ToolIoView({ snapshot }: { snapshot: StateSnapshot }) {
  const { tool_call, tool_result } = snapshot;

  if (!tool_call && !tool_result) {
    return (
      <div className="border border-dashed border-[#cfd1d6] bg-white px-3 py-4 text-center font-mono text-[11px] text-[#7b7f8a]">
        No tool invocation recorded on this step.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tool_call && (
        <div className="space-y-2 border border-[#e6e7ea] bg-white p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-[#14161c]">
              <Wrench className="h-3.5 w-3.5 text-[#2b8bf2]" />
              <span>{tool_call.tool_name}</span>
            </div>
            {tool_call.applied_policy_ids.length > 0 && (
              <span className="border border-[#bbf7d0] bg-[#ecfdf3] px-1.5 py-0.5 font-mono text-[9px] text-[#15803d]">
                {tool_call.applied_policy_ids.length} policy patched
              </span>
            )}
          </div>

          {tool_call.applied_policy_ids.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tool_call.applied_policy_ids.map((id) => (
                <span
                  key={id}
                  className="border border-[#e6e7ea] bg-[#f6f7f9] px-1.5 py-0.5 font-mono text-[9px] text-[#555963]"
                >
                  {id}
                </span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 border border-[#e6e7ea] bg-[#f6f7f9] p-2">
              <div className="font-mono text-[9px] uppercase tracking-wider text-[#7b7f8a]">
                raw_args
              </div>
              <pre className="mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-[#14161c]">
                {formatJsonCompact(tool_call.raw_args)}
              </pre>
            </div>
            <div className="min-w-0 border border-[#bbf7d0] bg-[#ecfdf3]/45 p-2">
              <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#15803d]">
                normalized_args
              </div>
              <pre className="mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-[#14532d]">
                {formatJsonCompact(tool_call.normalized_args)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {tool_result && (
        <div className="space-y-1.5 border border-[#e6e7ea] bg-white p-2.5">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="uppercase tracking-wider text-[#555963]">
              tool_result
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[#7b7f8a]">
                {formatLatencyMs(tool_result.latency_ms)}
              </span>
              <span
                className={`border px-1.5 py-0.5 text-[9px] font-medium ${
                  tool_result.ok
                    ? "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]"
                    : "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                }`}
              >
                HTTP {tool_result.status_code}
              </span>
            </div>
          </div>

          {tool_result.error_message && (
            <p className="border border-[#fecaca] bg-[#fef2f2] px-2 py-1 font-mono text-[10px] text-[#991b1b]">
              {tool_result.error_type ? `${tool_result.error_type}: ` : ""}
              {tool_result.error_message}
            </p>
          )}

          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words border border-[#e6e7ea] bg-[#f6f7f9] p-2 font-mono text-[10px] text-[#14161c]">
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
      <div className="border border-dashed border-[#cfd1d6] bg-white px-3 py-4 text-center font-mono text-[11px] text-[#7b7f8a]">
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
            className="border border-[#e6e7ea] bg-white p-2"
          >
            <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#2b8bf2]">
              {role}
            </div>
            <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-[#14161c]">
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
    <section className="border border-[#e6e7ea] bg-[#f6f7f9]">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left"
      >
        <div className="flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-[#7b7f8a]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[#7b7f8a]" />
          )}
          <span className="text-[11px] font-medium text-[#14161c]">
            Engine Diagnostics
          </span>
        </div>
        <span
          className={`font-mono text-[10px] font-medium ${
            connection.status === "online"
              ? "text-[#15803d]"
              : connection.status === "connecting"
                ? "text-[#b45309]"
                : "text-[#dc2626]"
          }`}
        >
          {connection.status}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[#e6e7ea] bg-white px-3 py-2.5">
          <p className="mb-2 font-mono text-[10px] text-[#7b7f8a]">
            {engineUrl}/healthz
          </p>
          {connection.status === "online" ? (
            <dl className="divide-y divide-[#e6e7ea] font-mono text-[10px]">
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
            <p className="font-mono text-[10px] text-[#b45309]">
              Probing engine /healthz…
            </p>
          ) : (
            <div className="space-y-1">
              <p className="font-mono text-[10px] text-[#dc2626]">
                Unable to reach engine
              </p>
              <p className="break-all font-mono text-[10px] text-[#7b7f8a]">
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
      ? "text-[#15803d]"
      : highlight === "crimson"
        ? "text-[#dc2626]"
        : "text-[#14161c]";

  return (
    <div className="flex items-center justify-between py-1">
      <dt className="text-[#7b7f8a]">{label}</dt>
      <dd className={`tabular-nums ${valueColor}`}>{value}</dd>
    </div>
  );
}
