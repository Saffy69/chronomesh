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
        className: "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]",
      };
    case "breaker_tripped":
      return {
        label: "BREAKER TRIPPED",
        className: "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]",
      };
    case "fork_running":
      return {
        label: "FORKING",
        className: "border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]",
      };
    case "running":
      return {
        label: "RUNNING",
        className: "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]",
      };
    case "rejected":
      return {
        label: "PRUNED",
        className: "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]",
      };
    case "failed":
      return {
        label: "FAILED",
        className: "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]",
      };
    case "healthy":
    default:
      return {
        label: "HEALTHY",
        className: "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]",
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
        badge: "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]",
        label: "ADDED",
        border: "border-[var(--emerald-border)]",
      };
    case "removed":
      return {
        badge: "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]",
        label: "REMOVED",
        border: "border-[var(--crimson-border)]",
      };
    case "changed":
    default:
      return {
        badge: "border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]",
        label: "CHANGED",
        border: "border-[var(--amber-border)]",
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
      className="inline-flex cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--body)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[var(--emerald)]" />
          <span className="text-[var(--emerald)]">Copied</span>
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
      <div className="flex flex-col items-center justify-center gap-2 py-12 text-[var(--mute)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--cobalt)]" />
        <span className="font-mono text-[11px]">Loading snapshot checkpoint…</span>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="space-y-4">
        <section className="border border-[var(--line)] bg-[var(--surface)] p-3.5">
          <h2 className="text-[13px] font-medium text-[var(--ink)]">
            State Time-Machine
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--body)]">
            Select any snapshot node on the DAG canvas to inspect its immutable
            SHA-256 checkpoint, side-by-side memory delta, tool call arguments,
            or fork manually from that exact state.
          </p>
          <div className="mt-3 border border-dashed border-[var(--line-strong)] bg-[var(--paper)] px-3 py-5 text-center font-mono text-[11px] text-[var(--mute)]">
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
      <section className="border border-[var(--line)] bg-[var(--surface)] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-[var(--mute)]">
                STEP {snapshot.step_index}
              </span>
              <span className="text-[var(--line-strong)]">·</span>
              <span className="truncate font-mono text-[10px] text-[var(--body)]">
                {snapshot.node_id}
              </span>
            </div>
            <h2 className="mt-0.5 truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
              {matchingNode?.label ?? snapshot.node_id}
            </h2>
            <p className="mt-0.5 truncate text-[12px] text-[var(--body)]">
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
        <div className="mt-2.5 flex items-center justify-between gap-2 border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Hash className="h-3 w-3 shrink-0 text-[var(--cobalt)]" />
            <span
              title={`sha256:${snapshot.content_hash}`}
              className="truncate font-mono text-[10px] text-[var(--ink)]"
            >
              sha256:{snapshot.content_hash.slice(0, 16)}…
              {snapshot.content_hash.slice(-6)}
            </span>
          </div>
          <CopyButton value={snapshot.content_hash} label="SHA-256" />
        </div>

        {/* Branch & Parent Time-Travel Lineage */}
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          <div className="flex items-center justify-between gap-1 border border-[var(--line)] bg-[var(--paper)] px-2 py-1">
            <span className="flex items-center gap-1 text-[var(--mute)]">
              <GitBranch className="h-3 w-3 text-[var(--mute)]" />
              branch
            </span>
            <span
              title={snapshot.branch_id}
              className={`truncate font-medium ${
                snapshot.branch_kind === "manual_fork"
                  ? "text-[var(--cobalt)]"
                  : snapshot.branch_kind === "counterfactual"
                    ? "text-[var(--amber)]"
                    : "text-[var(--ink)]"
              }`}
            >
              {snapshot.branch_id}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 border border-[var(--line)] bg-[var(--paper)] px-2 py-1">
            <span className="text-[var(--mute)]">model</span>
            <span
              title={snapshot.model_id}
              className="truncate text-[var(--ink)]"
            >
              {snapshot.model_id}
            </span>
          </div>
          <div className="col-span-2 flex items-center justify-between gap-2 border border-[var(--line)] bg-[var(--paper)] px-2 py-1">
            <span className="text-[var(--mute)]">execution</span>
            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                snapshot.telemetry.execution_mode === "live_llm"
                  ? "text-[var(--emerald)]"
                  : "text-[var(--amber)]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  snapshot.telemetry.execution_mode === "live_llm"
                    ? "bg-[var(--emerald)]"
                    : "bg-[var(--amber)]"
                }`}
              />
              {snapshot.telemetry.execution_mode === "live_llm"
                ? `LIVE LLM · ${snapshot.telemetry.llm_provider ?? "live"}`
                : `DETERMINISTIC REPLAY · ${snapshot.telemetry.llm_provider ?? "deterministic-fixture"}`}
            </span>
          </div>
        </div>

        {parentSnapshotId && (
          <button
            type="button"
            onClick={() => {
              void selectSnapshot(parentSnapshotId);
            }}
            className="mt-2 flex w-full cursor-pointer items-center justify-between border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1.5 font-mono text-[10px] text-[var(--body)] transition-colors hover:border-[var(--cobalt)] hover:text-[var(--ink)]"
          >
            <span className="flex items-center gap-1.5">
              <ArrowLeft className="h-3 w-3 text-[var(--cobalt)]" />
              Jump to parent snapshot
            </span>
            <span className="truncate text-[var(--ink)]">
              {parentSnapshotId.slice(0, 14)}…
            </span>
          </button>
        )}

        {/* Telemetry Strip */}
        <div className="mt-2.5 grid grid-cols-4 gap-1.5 border-t border-[var(--line)] pt-2.5 font-mono tabular-nums">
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
        <section className="border border-[var(--crimson-border)] bg-[var(--crimson-soft)] p-3">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--crimson)]">
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Execution Error</span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-[var(--crimson)]">
            {snapshot.error_message}
          </p>
        </section>
      )}

      {/* Manual Fork Editor Slot */}
      {forkEditorSlot}

      {/* Payload / Diff Inspector */}
      <section className="border border-[var(--line)] bg-[var(--surface)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 border border-[var(--line)] bg-[var(--paper)] p-0.5 font-mono text-[10px]">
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
                <span className="text-[var(--emerald)]">+{addedCount}</span>
              )}
              {changedCount > 0 && (
                <span className="text-[var(--amber)]">~{changedCount}</span>
              )}
              {removedCount > 0 && (
                <span className="text-[var(--crimson)]">-{removedCount}</span>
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
      className="border border-[var(--line)] bg-[var(--paper)] px-2 py-1"
    >
      <div className="text-[9px] uppercase tracking-wider text-[var(--mute)]">
        {label}
      </div>
      <div
        className={`mt-0.5 truncate text-[11px] font-semibold ${
          accent === "amber" ? "text-[var(--amber)]" : "text-[var(--ink)]"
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
          ? "bg-[var(--cobalt)] text-white"
          : "text-[var(--body)] hover:text-[var(--ink)]"
      }`}
    >
      {label}
    </button>
  );
}

function BreakerDiagnosticCard({ event }: { event: BreakerEvent }) {
  return (
    <section className="border border-[var(--crimson-border)] bg-[var(--crimson-soft)] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--crimson)]">
          <ShieldAlert className="h-3.5 w-3.5 text-[var(--crimson)]" />
          <span>Circuit Breaker Halted</span>
        </div>
        <span className="border border-[var(--crimson-border)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[9px] font-medium text-[var(--crimson)]">
          rewind -{event.recommended_rewind_depth}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
        <span className="border border-[var(--crimson-border)] bg-[var(--paper)] px-1.5 py-0.5 text-[var(--crimson)]">
          {event.reason}
        </span>
        <span className="border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 text-[var(--ink)]">
          {event.invariant_name}
        </span>
      </div>

      <p className="mt-2 text-[12px] leading-relaxed text-[var(--crimson)]">
        {event.diagnostic_summary}
      </p>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="min-w-0 border border-[var(--crimson-border)] bg-[var(--paper)] p-2">
          <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--crimson)]">
            Observed
          </div>
          <pre className="mt-1 max-h-28 overflow-auto font-mono text-[10px] leading-snug text-[var(--crimson)]">
            {formatJsonCompact(event.observed_value)}
          </pre>
        </div>
        <div className="min-w-0 border border-[var(--emerald-border)] bg-[var(--paper)] p-2">
          <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
            Expected Contract
          </div>
          <pre className="mt-1 max-h-28 overflow-auto font-mono text-[10px] leading-snug text-[var(--emerald)]">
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
      <div className="border border-dashed border-[var(--line-strong)] bg-[var(--paper)] px-3 py-4 text-center">
        <p className="font-mono text-[11px] text-[var(--body)]">
          {hasParent
            ? "No memory keys changed relative to parent snapshot."
            : "Root checkpoint — no parent snapshot to diff against."}
        </p>
        <button
          type="button"
          onClick={onShowFullState}
          className="mt-2 cursor-pointer border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 font-mono text-[10px] text-[var(--ink)] transition-colors hover:border-[var(--cobalt)] hover:text-[var(--cobalt)]"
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
            className={`overflow-hidden border bg-[var(--paper)] ${styles.border}`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5">
              <span
                title={entry.path}
                className="truncate font-mono text-[11px] font-medium text-[var(--ink)]"
              >
                {entry.path}
              </span>
              <span
                className={`shrink-0 border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${styles.badge}`}
              >
                {styles.label}
              </span>
            </div>

            <div className="grid grid-cols-2 divide-x divide-[var(--line)]">
              <div className="min-w-0 p-2">
                <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--mute)]">
                  Before
                </div>
                <pre
                  className={`mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug ${
                    entry.kind === "removed"
                      ? "text-[var(--crimson)]"
                      : entry.kind === "added"
                        ? "text-[var(--mute)]"
                        : "text-[var(--body)]"
                  }`}
                >
                  {entry.kind === "added"
                    ? "∅"
                    : formatJsonCompact(entry.before)}
                </pre>
              </div>

              <div className="min-w-0 p-2">
                <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--mute)]">
                  After
                </div>
                <pre
                  className={`mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug ${
                    entry.kind === "added"
                      ? "text-[var(--emerald)]"
                      : entry.kind === "changed"
                        ? "text-[var(--amber)]"
                        : "text-[var(--mute)]"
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
        <span className="font-mono text-[10px] text-[var(--body)]">
          memory_state ({Object.keys(snapshot.memory_state).length} keys)
        </span>
        <CopyButton value={formatted} label="Copy JSON" />
      </div>
      <pre className="max-h-72 overflow-auto border border-[var(--line)] bg-[var(--paper)] p-2.5 font-mono text-[10px] leading-relaxed text-[var(--ink)]">
        {formatted}
      </pre>
    </div>
  );
}

function ToolIoView({ snapshot }: { snapshot: StateSnapshot }) {
  const { tool_call, tool_result } = snapshot;

  if (!tool_call && !tool_result) {
    return (
      <div className="border border-dashed border-[var(--line-strong)] bg-[var(--paper)] px-3 py-4 text-center font-mono text-[11px] text-[var(--mute)]">
        No tool invocation recorded on this step.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tool_call && (
        <div className="space-y-2 border border-[var(--line)] bg-[var(--paper)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--ink)]">
              <Wrench className="h-3.5 w-3.5 text-[var(--cobalt)]" />
              <span>{tool_call.tool_name}</span>
            </div>
            {tool_call.applied_policy_ids.length > 0 && (
              <span className="border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--emerald)]">
                {tool_call.applied_policy_ids.length} policy patched
              </span>
            )}
          </div>

          {tool_call.applied_policy_ids.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tool_call.applied_policy_ids.map((id) => (
                <span
                  key={id}
                  className="border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)]"
                >
                  {id}
                </span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 border border-[var(--line)] bg-[var(--surface)] p-2">
              <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--mute)]">
                raw_args
              </div>
              <pre className="mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-[var(--ink)]">
                {formatJsonCompact(tool_call.raw_args)}
              </pre>
            </div>
            <div className="min-w-0 border border-[var(--emerald-border)] bg-[var(--emerald-soft)]/45 p-2">
              <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
                normalized_args
              </div>
              <pre className="mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-[var(--emerald)]">
                {formatJsonCompact(tool_call.normalized_args)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {tool_result && (
        <div className="space-y-1.5 border border-[var(--line)] bg-[var(--paper)] p-2.5">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="uppercase tracking-wider text-[var(--body)]">
              tool_result
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[var(--mute)]">
                {formatLatencyMs(tool_result.latency_ms)}
              </span>
              <span
                className={`border px-1.5 py-0.5 text-[9px] font-medium ${
                  tool_result.ok
                    ? "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
                    : "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]"
                }`}
              >
                HTTP {tool_result.status_code}
              </span>
            </div>
          </div>

          {tool_result.error_message && (
            <p className="border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-2 py-1 font-mono text-[10px] text-[var(--crimson)]">
              {tool_result.error_type ? `${tool_result.error_type}: ` : ""}
              {tool_result.error_message}
            </p>
          )}

          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words border border-[var(--line)] bg-[var(--surface)] p-2 font-mono text-[10px] text-[var(--ink)]">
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
      <div className="border border-dashed border-[var(--line-strong)] bg-[var(--paper)] px-3 py-4 text-center font-mono text-[11px] text-[var(--mute)]">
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
            className="border border-[var(--line)] bg-[var(--paper)] p-2"
          >
            <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--cobalt)]">
              {role}
            </div>
            <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-[var(--ink)]">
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
    <section className="border border-[var(--line)] bg-[var(--surface)]">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left"
      >
        <div className="flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--mute)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[var(--mute)]" />
          )}
          <span className="text-[11px] font-medium text-[var(--ink)]">
            Engine Diagnostics
          </span>
        </div>
        <span
          className={`font-mono text-[10px] font-medium ${
            connection.status === "online"
              ? "text-[var(--emerald)]"
              : connection.status === "connecting"
                ? "text-[var(--amber)]"
                : "text-[var(--crimson)]"
          }`}
        >
          {connection.status}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[var(--line)] bg-[var(--paper)] px-3 py-2.5">
          <p className="mb-2 font-mono text-[10px] text-[var(--mute)]">
            {engineUrl}/healthz
          </p>
          {connection.status === "online" ? (
            <dl className="divide-y divide-[var(--line)] font-mono text-[10px]">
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
            <p className="font-mono text-[10px] text-[var(--amber)]">
              Probing engine /healthz…
            </p>
          ) : (
            <div className="space-y-1">
              <p className="font-mono text-[10px] text-[var(--crimson)]">
                Unable to reach engine
              </p>
              <p className="break-all font-mono text-[10px] text-[var(--mute)]">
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
      ? "text-[var(--emerald)]"
      : highlight === "crimson"
        ? "text-[var(--crimson)]"
        : "text-[var(--ink)]";

  return (
    <div className="flex items-center justify-between py-1">
      <dt className="text-[var(--mute)]">{label}</dt>
      <dd className={`tabular-nums ${valueColor}`}>{value}</dd>
    </div>
  );
}
