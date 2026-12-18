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
  if (
    run.status === "running" ||
    run.status === "healing" ||
    run.status === "pending"
  ) {
    return {
      label: run.status.toUpperCase(),
      dotClass: "bg-[#2b8bf2] animate-pulse",
      pillClass: "border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]",
    };
  }
  if (run.status === "escalated" || run.status === "failed") {
    return {
      label: run.status.toUpperCase(),
      dotClass: "bg-[#dc2626]",
      pillClass: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
    };
  }
  if (run.healed_count > 0) {
    return {
      label: "HEALED",
      dotClass: "bg-[#d97706]",
      pillClass: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]",
    };
  }
  if (run.total_retries === 0) {
    return {
      label: "0-RETRY",
      dotClass: "bg-[#15803d]",
      pillClass: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
    };
  }
  return {
    label: "COMPLETED",
    dotClass: "bg-[#15803d]",
    pillClass: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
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
        className={`flex cursor-pointer items-center gap-1.5 border px-2 py-1 font-mono text-[11px] transition-colors ${
          open
            ? "border-[#14161c] bg-[#f6f7f9] text-[#14161c]"
            : "border-[#e6e7ea] bg-white text-[#555963] hover:border-[#cfd1d6] hover:bg-[#f6f7f9] hover:text-[#14161c]"
        }`}
      >
        <History className="h-3.5 w-3.5 text-[#7b7f8a]" aria-hidden="true" />
        {activeBadge && (
          <span className={`h-1.5 w-1.5 rounded-full ${activeBadge.dotClass}`} />
        )}
        <span className="hidden sm:inline">
          {activeRun ? shortRunLabel(activeRun.run_id) : "Runs"}
        </span>
        <span className="bg-[#f6f7f9] px-1 py-0 text-[10px] tabular-nums text-[#7b7f8a]">
          {runs.length}
        </span>
        <ChevronDown
          className={`h-3 w-3 text-[#7b7f8a] transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Execution run history"
          className="absolute top-full right-0 z-50 mt-1.5 w-80 overflow-hidden border border-[#e6e7ea] bg-white shadow-[0_24px_48px_-20px_rgba(20,22,28,0.22)]"
        >
          <div className="flex items-center justify-between border-b border-[#e6e7ea] bg-[#f6f7f9] px-3 py-2">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#555963]">
              Run History ({visibleRuns.length})
            </span>
            <div className="flex items-center border border-[#e6e7ea] bg-white p-0.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setFilterByScenario(false)}
                className={`cursor-pointer px-1.5 py-0.5 transition-colors ${
                  !filterByScenario
                    ? "bg-[#2b8bf2] text-white"
                    : "text-[#7b7f8a] hover:text-[#14161c]"
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilterByScenario(true)}
                className={`cursor-pointer px-1.5 py-0.5 transition-colors ${
                  filterByScenario
                    ? "bg-[#2b8bf2] text-white"
                    : "text-[#7b7f8a] hover:text-[#14161c]"
                }`}
              >
                {SCENARIO_SHORT_LABELS[selectedScenarioId] ?? "Scenario"}
              </button>
            </div>
          </div>

          <div className="max-h-80 divide-y divide-[#e6e7ea] overflow-y-auto">
            {visibleRuns.length === 0 ? (
              <div className="px-3.5 py-6 text-center font-mono text-[11px] text-[#7b7f8a]">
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
                    className={`flex w-full cursor-pointer flex-col gap-1.5 px-3 py-2.5 text-left transition-colors ${
                      isSelected ? "bg-[#eff6ff]/70" : "hover:bg-[#f6f7f9]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="border border-[#e6e7ea] bg-[#f6f7f9] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#555963]">
                          {scenarioLabel}
                        </span>
                        <span className="truncate font-mono text-[11px] font-medium text-[#14161c]">
                          {shortRunLabel(run.run_id)}
                        </span>
                        {isShowcase && (
                          <span className="bg-[#eff6ff] px-1 py-0 font-mono text-[9px] font-medium text-[#2b8bf2]">
                            SEEDED
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`border px-1.5 py-0 font-mono text-[9px] font-medium ${badge.pillClass}`}
                        >
                          {badge.label}
                        </span>
                        {isSelected && (
                          <Check className="h-3 w-3 text-[#2b8bf2]" />
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#7b7f8a]">
                      <div className="flex items-center gap-2">
                        <span>{run.total_retries} retries</span>
                        <span>·</span>
                        <span>{formatLatencyMs(run.total_latency_ms)}</span>
                        <span>·</span>
                        <span>{formatUsd(run.total_cost_usd)}</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[#7b7f8a]">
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
