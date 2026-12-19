"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitFork,
  Loader2,
  Play,
  RotateCcw,
  Wand2,
} from "lucide-react";
import type { ManualForkResponse, StateSnapshot } from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

const MODEL_OVERRIDE_OPTIONS: ReadonlyArray<{ value: string; label: string }> =
  [
    { value: "", label: "Keep snapshot model" },
    { value: "gemini-2.5-flash", label: "gemini-2.5-flash (fast)" },
    { value: "gemini-2.5-pro", label: "gemini-2.5-pro (reasoning)" },
    { value: "gpt-4o-mini", label: "gpt-4o-mini (failover)" },
    { value: "claude-3-5-sonnet", label: "claude-3-5-sonnet (failover)" },
  ];

function sanitizeBranchLabel(nodeId: string): string {
  const cleaned = nodeId
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return cleaned ? `manual-${cleaned}` : "manual-fork";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function computeMemoryPatch(
  original: Record<string, unknown>,
  edited: Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(edited)) {
    const prev = original[key];
    if (
      !(key in original) ||
      JSON.stringify(prev) !== JSON.stringify(value)
    ) {
      patch[key] = value;
    }
  }
  return patch;
}

export function ManualForkEditor() {
  const selectedSnapshotDetail = useRunStore((s) => s.selectedSnapshotDetail);
  const snapshot = selectedSnapshotDetail?.snapshot ?? null;

  if (!snapshot) return null;

  return (
    <ManualForkEditorInner key={snapshot.snapshot_id} snapshot={snapshot} />
  );
}

function ManualForkEditorInner({ snapshot }: { snapshot: StateSnapshot }) {
  const forkFromSnapshot = useRunStore((s) => s.forkFromSnapshot);
  const isForking = useRunStore((s) => s.isForking);

  const initialJson = useMemo(
    () => JSON.stringify(snapshot.memory_state, null, 2),
    [snapshot.memory_state],
  );

  const [isOpen, setIsOpen] = useState(false);
  const [jsonText, setJsonText] = useState(initialJson);
  const [branchLabel, setBranchLabel] = useState(() =>
    sanitizeBranchLabel(snapshot.node_id),
  );
  const [overrideModelId, setOverrideModelId] = useState("");
  const [overrideInstruction, setOverrideInstruction] = useState("");
  const [replaySourceNode, setReplaySourceNode] = useState(
    snapshot.status === "breaker_tripped" || snapshot.status === "failed",
  );
  const [loadActivePolicies, setLoadActivePolicies] = useState(true);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ManualForkResponse | null>(null);

  const parseState = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(jsonText);
      if (!isPlainRecord(parsed)) {
        return {
          ok: false as const,
          error: "Root value must be a JSON object ({ ... }).",
          patch: {} as Record<string, unknown>,
          patchCount: 0,
        };
      }
      const patch = computeMemoryPatch(snapshot.memory_state, parsed);
      return {
        ok: true as const,
        parsed,
        patch,
        patchCount: Object.keys(patch).length,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid JSON syntax",
        patch: {} as Record<string, unknown>,
        patchCount: 0,
      };
    }
  }, [jsonText, snapshot.memory_state]);

  const handleFormat = () => {
    if (!parseState.ok) return;
    setJsonText(JSON.stringify(parseState.parsed, null, 2));
  };

  const handleReset = () => {
    setJsonText(initialJson);
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parseState.ok || isForking) return;

    setSubmitError(null);
    setLastResult(null);

    const trimmedLabel = branchLabel.trim() || "manual-fork";
    const trimmedInstruction = overrideInstruction.trim();

    const response = await forkFromSnapshot({
      source_snapshot_id: snapshot.snapshot_id,
      memory_patch: parseState.patch,
      branch_label: trimmedLabel.slice(0, 64),
      override_model_id: overrideModelId || null,
      override_system_instruction: trimmedInstruction || null,
      replay_source_node: replaySourceNode,
      load_active_policies: loadActivePolicies,
    });

    if (!response) {
      setSubmitError(
        useRunStore.getState().error ??
          "Fork request failed. Check engine logs for details.",
      );
      return;
    }

    setLastResult(response);
  };

  return (
    <section className="border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)]/45">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-[var(--cobalt-soft)]"
      >
        <div className="flex min-w-0 items-center gap-2">
          <GitFork className="h-3.5 w-3.5 shrink-0 text-[var(--cobalt)]" />
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-[var(--ink)]">
              Edit State JSON &amp; Fork From Here
            </div>
            <div className="truncate font-mono text-[10px] text-[var(--body)]">
              Copy-on-write replay from #{snapshot.content_hash.slice(0, 8)}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!isOpen && (
            <span className="bg-[var(--cobalt)] px-1.5 py-0.5 font-mono text-[9px] font-medium text-white">
              FORK
            </span>
          )}
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--body)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[var(--body)]" />
          )}
        </div>
      </button>

      {isOpen && (
        <form
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
          className="space-y-3 border-t border-[var(--cobalt-border)] bg-[var(--paper)] p-3"
        >
          {/* Memory JSON Editor */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="manual-fork-json"
                className="font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--body)]"
              >
                memory_state (JSON patch)
              </label>
              <div className="flex items-center gap-1.5">
                {parseState.ok ? (
                  <span
                    className={`border px-1.5 py-0.5 font-mono text-[9px] tabular-nums ${
                      parseState.patchCount > 0
                        ? "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]"
                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]"
                    }`}
                  >
                    {parseState.patchCount} key
                    {parseState.patchCount === 1 ? "" : "s"} patched
                  </span>
                ) : (
                  <span className="border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--crimson)]">
                    Invalid JSON
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleFormat}
                  disabled={!parseState.ok}
                  title="Format JSON"
                  className="inline-flex cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:opacity-40"
                >
                  <Wand2 className="h-2.5 w-2.5" />
                  Fmt
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  title="Reset to snapshot memory"
                  className="inline-flex cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  Reset
                </button>
              </div>
            </div>

            <textarea
              id="manual-fork-json"
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              rows={8}
              spellCheck={false}
              className={`w-full border bg-[var(--surface)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink)] focus:bg-[var(--paper)] focus:outline-none ${
                parseState.ok
                  ? "border-[var(--line)] focus:border-[var(--cobalt)]"
                  : "border-[var(--crimson)] focus:border-[var(--crimson)]"
              }`}
            />

            {!parseState.ok && (
              <p className="mt-1 flex items-start gap-1.5 font-mono text-[10px] text-[var(--crimson)]">
                <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{parseState.error}</span>
              </p>
            )}
          </div>

          {/* Branch Label & Model Override */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="manual-fork-branch"
                className="mb-1 block font-mono text-[10px] text-[var(--body)]"
              >
                branch_label
              </label>
              <input
                id="manual-fork-branch"
                type="text"
                maxLength={64}
                value={branchLabel}
                onChange={(e) => setBranchLabel(e.target.value)}
                placeholder="manual-fork"
                className="w-full border border-[var(--line)] bg-[var(--surface)] px-2 py-1.5 font-mono text-[11px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:bg-[var(--paper)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="manual-fork-model"
                className="mb-1 block font-mono text-[10px] text-[var(--body)]"
              >
                override_model_id
              </label>
              <select
                id="manual-fork-model"
                value={overrideModelId}
                onChange={(e) => setOverrideModelId(e.target.value)}
                className="w-full border border-[var(--line)] bg-[var(--surface)] px-2 py-1.5 font-mono text-[11px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:bg-[var(--paper)] focus:outline-none"
              >
                {MODEL_OVERRIDE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* System Instruction Override */}
          <div>
            <label
              htmlFor="manual-fork-instruction"
              className="mb-1 block font-mono text-[10px] text-[var(--body)]"
            >
              override_system_instruction (optional)
            </label>
            <input
              id="manual-fork-instruction"
              type="text"
              value={overrideInstruction}
              onChange={(e) => setOverrideInstruction(e.target.value)}
              placeholder="e.g. Enforce strict amount_cents integer schema..."
              className="w-full border border-[var(--line)] bg-[var(--surface)] px-2 py-1.5 font-mono text-[11px] text-[var(--ink)] placeholder:text-[var(--mute)] focus:border-[var(--cobalt)] focus:bg-[var(--paper)] focus:outline-none"
            />
          </div>

          {/* Execution Options */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10px] text-[var(--body)]">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={replaySourceNode}
                onChange={(e) => setReplaySourceNode(e.target.checked)}
                className="h-3.5 w-3.5 border-[var(--line-strong)] accent-[#2b8bf2]"
              />
              <span>Replay source node</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={loadActivePolicies}
                onChange={(e) => setLoadActivePolicies(e.target.checked)}
                className="h-3.5 w-3.5 border-[var(--line-strong)] accent-[#2b8bf2]"
              />
              <span>Apply active policies</span>
            </label>
          </div>

          {/* Error / Success feedback */}
          {submitError && (
            <div className="flex items-start gap-1.5 border border-[var(--crimson-border)] bg-[var(--crimson-soft)] p-2 font-mono text-[10px] text-[var(--crimson)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {lastResult && (
            <div className="flex items-start gap-1.5 border border-[var(--emerald-border)] bg-[var(--emerald-soft)] p-2 font-mono text-[10px] text-[var(--emerald)]">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Spawned branch{" "}
                <strong className="text-[var(--emerald)]">
                  {lastResult.branch_id}
                </strong>{" "}
                ({lastResult.snapshots.length} snapshots · {lastResult.status})
              </span>
            </div>
          )}

          {/* Submit Action */}
          <button
            type="submit"
            disabled={!parseState.ok || isForking}
            className="flex w-full cursor-pointer items-center justify-center gap-1.5 bg-[var(--cobalt)] px-3 py-2 font-mono text-[11px] font-medium text-white transition-colors hover:bg-[var(--cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isForking ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Forking &amp; Replaying Forward…</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>Fork &amp; Replay Forward</span>
              </>
            )}
          </button>
        </form>
      )}
    </section>
  );
}
