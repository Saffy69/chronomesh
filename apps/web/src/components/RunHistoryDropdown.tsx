"use client";

import { Check, ChevronDown, Clock, History } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatLatencyMs, formatUsd } from "@/lib/roi";
import type { RunSummary } from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

const SCENARIO_SHORT_LABELS: Record<string, string> = {
  finops_refund: "FinOps",
  sre_triage: "SRE",
  sql_copilot: "SQL",
};

function shortRunLabel(runId: string): string {
  if (runId === "run_showcase_finops") return "showcase";
  return runId.replace(/^run_/, "").slice(0, 8);
}

function formatRelativeTime(isoTimestamp: string): string {
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 15) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function runStatusBadge(run: RunSummary): {
  label: string;
  dotClass: string;
  pillClass: string;
} {
  if (run.status === "running" || run.status === "healing" || run.status === "pending") {
    return {
      label: run.status.toUpperCase(),
      dotClass: "bg-amber-400 animate-pulse",
      pillClass: "border-amber-500/35 bg-amber-500/12 text-amber-300",
    };
  }
  if (run.status === "escalated" || run.status === "failed") {
    return {
      label: run.status.toUpperCase(),
      dotClass: "bg-red-500",
      pillClass: "border-red-500/35 bg-red-500/12 text-red-300",
    };
  }
  if (run.healed_count > 0) {
    return {
      label: "HEALED",
      dotClass: "bg-amber-400",
      pillClass: "border-amber-500/35 bg-amber-500/12 text-amber-300",
    };
  }
  if (run.total_retries === 0) {
    return {
      label: "0-RETRY",
      dotClass: "bg-emerald-400",
      pillClass: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
    };
  }
  return {
    label: "COMPLETED",
    dotClass: "bg-emerald-400",
    pillClass: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
  };
}

export function RunHistoryDropdown() {
  const [open, setOpen] = useState(false);
  const [filterByScenario, setFilterByScenario] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const runs = useRunStore((s) => s.runs);
  const activeRunId = useRunStore((s) => s.activeRunId);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const selectRun = useRunStore((s) => s.selectRun);

  const activeRun = useMemo(
    () => runs.find((r) => r.run_id === activeRunId) ?? null,
    [runs, activeRunId],
  );

  const visibleRuns = useMemo(() => {
    if (!filterByScenario || !selectedScenarioId) return runs;
    return runs.filter((r) => r.scenario_id === selectedScenarioId);
  }, [runs, filterByScenario, selectedScenarioId]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const activeBadge = activeRun ? runStatusBadge(activeRun) : null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title="Switch between persisted execution runs"
        className={`flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
          open
            ? "border-slate-500/60 bg-[#121A2B] text-slate-100"
            : "border-[#1E293B] bg-[#090D16] text-slate-300 hover:border-[#334155] hover:bg-[#121A2B]"
        }`}
      >
        <History className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        {activeBadge && (
          <span className={`h-1.5 w-1.5 rounded-full ${activeBadge.dotClass}`} />
        )}
        <span className="hidden sm:inline">
          {activeRun ? shortRunLabel(activeRun.run_id) : "Runs"}
        </span>
        <span className="rounded bg-[#121A2B] px-1 py-0 text-[10px] tabular-nums text-slate-400">
          {runs.length}
        </span>
        <ChevronDown
          className={`h-3 w-3 text-slate-500 transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Execution run history"
          className="absolute top-full right-0 z-50 mt-1.5 w-80 overflow-hidden rounded-md border border-[#1E293B] bg-[#0D1320] shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#090D16] px-3 py-2">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-slate-400">
              Run History ({visibleRuns.length})
            </span>
            <div className="flex items-center rounded border border-[#1E293B] bg-[#0D1320] p-0.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setFilterByScenario(false)}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  !filterByScenario
                    ? "bg-[#121A2B] text-slate-100"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilterByScenario(true)}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  filterByScenario
                    ? "bg-[#121A2B] text-slate-100"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {SCENARIO_SHORT_LABELS[selectedScenarioId] ?? "Scenario"}
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#1E293B]/60">
            {visibleRuns.length === 0 ? (
              <div className="px-3.5 py-6 text-center font-mono text-[11px] text-slate-500">
                No execution runs recorded yet.
              </div>
            ) : (
              visibleRuns.map((run) => {
                const isSelected = run.run_id === activeRunId;
                const badge = runStatusBadge(run);
                const scenarioLabel =
                  SCENARIO_SHORT_LABELS[run.scenario_id] ?? run.scenario_id;
                const isShowcase = run.run_id === "run_showcase_finops";

                return (
                  <button
                    key={run.run_id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setOpen(false);
                      void selectRun(run.run_id);
                    }}
                    className={`flex w-full flex-col gap-1.5 px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? "bg-[#121A2B]"
                        : "hover:bg-[#121A2B]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-300">
                          {scenarioLabel}
                        </span>
                        <span className="truncate font-mono text-[11px] font-medium text-slate-200">
                          {shortRunLabel(run.run_id)}
                        </span>
                        {isShowcase && (
                          <span className="rounded bg-emerald-500/15 px-1 py-0 font-mono text-[9px] text-emerald-300">
                            SEEDED
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0 font-mono text-[9px] ${badge.pillClass}`}
                        >
                          {badge.label}
                        </span>
                        {isSelected && (
                          <Check className="h-3 w-3 text-emerald-400" />
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-500">
                      <div className="flex items-center gap-2">
                        <span>{run.total_retries} retries</span>
                        <span>·</span>
                        <span>{formatLatencyMs(run.total_latency_ms)}</span>
                        <span>·</span>
                        <span>{formatUsd(run.total_cost_usd)}</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                        {formatRelativeTime(run.created_at)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
