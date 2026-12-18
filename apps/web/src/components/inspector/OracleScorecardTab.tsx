"use client";

import { useMemo } from "react";
import {
  Award,
  CheckCircle2,
  Crosshair,
  Scale,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  BranchOutcome,
  OracleCheckResult,
  OracleScorecard,
} from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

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

function getOutcomeBadge(outcome: BranchOutcome): {
  label: string;
  className: string;
  barClass: string;
  cardBorder: string;
} {
  switch (outcome) {
    case "promoted":
      return {
        label: "PROMOTED",
        className: "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]",
        barClass: "bg-[#15803d]",
        cardBorder: "border-[#86efac]",
      };
    case "failed":
      return {
        label: "FAILED",
        className: "border-[#fecdd3] bg-[#fff1f2] text-[#be123c]",
        barClass: "bg-[#e11d48]",
        cardBorder: "border-[#fda4af]",
      };
    case "rejected":
    default:
      return {
        label: "PRUNED",
        className: "border-[#e6e7ea] bg-[#f6f7f9] text-[#7b7f8a]",
        barClass: "bg-[#94a3b8]",
        cardBorder: "border-[#e6e7ea]",
      };
  }
}

function getCategoryStyle(category: OracleCheckResult["category"]): string {
  switch (category) {
    case "schema":
      return "border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]";
    case "invariant":
      return "border-[#fde68a] bg-[#fffbeb] text-[#b45309]";
    case "dry_run":
      return "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]";
    case "budget":
    default:
      return "border-[#e6e7ea] bg-[#f6f7f9] text-[#555963]";
  }
}

function sortScorecards(cards: OracleScorecard[]): OracleScorecard[] {
  const rank = (outcome: BranchOutcome): number => {
    if (outcome === "promoted") return 0;
    if (outcome === "rejected") return 1;
    return 2;
  };
  return [...cards].sort((a, b) => {
    const r = rank(a.outcome) - rank(b.outcome);
    if (r !== 0) return r;
    return b.pareto_score - a.pareto_score;
  });
}

export function OracleScorecardTab() {
  const runDetail = useRunStore((s) => s.runDetail);
  const selectedSnapshotId = useRunStore((s) => s.selectedSnapshotId);
  const selectSnapshot = useRunStore((s) => s.selectSnapshot);

  const sortedCards = useMemo(
    () => sortScorecards(runDetail?.scorecards ?? []),
    [runDetail?.scorecards],
  );

  const promoted = useMemo(
    () => sortedCards.find((c) => c.outcome === "promoted") ?? null,
    [sortedCards],
  );

  const passedGateCount = useMemo(
    () =>
      sortedCards.filter(
        (c) => c.schema_valid && c.invariants_passed && c.dry_run_passed,
      ).length,
    [sortedCards],
  );

  if (sortedCards.length === 0) {
    return (
      <section className="border border-[#e6e7ea] bg-[#f6f7f9] p-3.5">
        <div className="flex items-center gap-2">
          <Scale className="h-3.5 w-3.5 text-[#2b8bf2]" />
          <h2 className="text-[13px] font-medium text-[#14161c]">
            Deterministic Verification Oracle
          </h2>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[#555963]">
          Every counterfactual fork must clear hard schema, domain invariant,
          and sandbox dry-run gates before Pareto cost/latency ranking.
        </p>
        <div className="mt-3 border border-dashed border-[#cfd1d6] bg-white px-3 py-5 text-center font-mono text-[11px] text-[#7b7f8a]">
          {runDetail
            ? "No counterfactual forks scored on this run (passed cleanly in 0 retries)."
            : "Run a fault-injected scenario to inspect Oracle branch scorecards."}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Winner Summary Banner */}
      <section className="border border-[#e6e7ea] bg-[#f6f7f9] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#2b8bf2]" />
            <h2 className="text-[13px] font-medium text-[#14161c]">
              Deterministic Oracle Summary
            </h2>
          </div>
          <span className="border border-[#e6e7ea] bg-white px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#555963]">
            {passedGateCount}/{sortedCards.length} gates passed
          </span>
        </div>

        {promoted ? (
          <div className="mt-2.5 border border-[#86efac] bg-[#ecfdf3] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Award className="h-3.5 w-3.5 shrink-0 text-[#15803d]" />
                <span className="truncate font-mono text-[11px] font-semibold text-[#14532d]">
                  {promoted.strategy_name}
                </span>
              </div>
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[#15803d]">
                P={promoted.pareto_score.toFixed(2)}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-[#15803d]">
              <span>{promoted.branch_id}</span>
              <span>
                {formatLatencyMs(promoted.latency_ms)} ·{" "}
                {formatCostUsd(promoted.cost_usd)}
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-2.5 border border-[#fde68a] bg-[#fffbeb] p-2.5 font-mono text-[10px] text-[#b45309]">
            No branch cleared all deterministic verification gates — run
            escalated for human review.
          </div>
        )}
      </section>

      {/* Per-Branch Scorecards */}
      <div className="space-y-3">
        {sortedCards.map((card) => {
          const visuals = getOutcomeBadge(card.outcome);
          const isSelected = card.snapshot_id === selectedSnapshotId;
          const pct = Math.min(100, Math.max(0, card.pareto_score * 100));

          return (
            <article
              key={`${card.branch_id}:${card.snapshot_id}`}
              className={`border bg-white p-3 transition-colors ${
                isSelected
                  ? "border-[#2b8bf2] ring-1 ring-[#2b8bf2]"
                  : visuals.cardBorder
              }`}
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-medium text-[#14161c]">
                    {card.strategy_name}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-[#7b7f8a]">
                    {card.branch_id}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void selectSnapshot(card.snapshot_id);
                    }}
                    title="Select branch terminal snapshot on canvas"
                    className="inline-flex cursor-pointer items-center gap-1 border border-[#e6e7ea] bg-[#f6f7f9] px-1.5 py-0.5 font-mono text-[9px] text-[#555963] transition-colors hover:border-[#2b8bf2] hover:text-[#2b8bf2]"
                  >
                    <Crosshair className="h-2.5 w-2.5" />
                    Focus
                  </button>
                  <span
                    className={`border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${visuals.className}`}
                  >
                    {visuals.label}
                  </span>
                </div>
              </div>

              {/* 3 Deterministic Gate Pills */}
              <div className="mt-2.5 grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                <GatePill label="Schema" passed={card.schema_valid} />
                <GatePill label="Invariants" passed={card.invariants_passed} />
                <GatePill label="Dry-Run" passed={card.dry_run_passed} />
              </div>

              {/* Pareto Score + Latency/Cost */}
              <div className="mt-2.5 border border-[#e6e7ea] bg-[#f6f7f9] p-2">
                <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                  <span className="text-[#555963]">
                    Pareto Score{" "}
                    <strong className="text-[#14161c]">
                      {card.pareto_score.toFixed(3)}
                    </strong>
                  </span>
                  <span className="text-[#555963]">
                    {formatLatencyMs(card.latency_ms)} ·{" "}
                    {formatCostUsd(card.cost_usd)}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#e6e7ea]">
                  <div
                    className={`h-full transition-all duration-300 ${visuals.barClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {/* Check-by-Check Pass/Fail Matrix */}
              {card.checks.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="font-mono text-[9px] uppercase tracking-wider text-[#7b7f8a]">
                    Verification Checks ({card.checks.length})
                  </div>
                  <div className="divide-y divide-[#e6e7ea] border border-[#e6e7ea] bg-[#f6f7f9]">
                    {card.checks.map((check, idx) => (
                      <div
                        key={`${check.check_name}:${idx}`}
                        className="flex items-start gap-2 px-2.5 py-2"
                      >
                        {check.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803d]" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#dc2626]" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] font-medium text-[#14161c]">
                              {check.check_name}
                            </span>
                            <span
                              className={`border px-1 py-0 font-mono text-[8px] uppercase tracking-wider ${getCategoryStyle(check.category)}`}
                            >
                              {check.category}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-[#555963]">
                            {check.detail}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function GatePill({ label, passed }: { label: string; passed: boolean }) {
  return (
    <div
      className={`flex items-center justify-center gap-1 border px-1.5 py-1 ${
        passed
          ? "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]"
          : "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
      }`}
    >
      {passed ? (
        <CheckCircle2 className="h-3 w-3 shrink-0" />
      ) : (
        <XCircle className="h-3 w-3 shrink-0" />
      )}
      <span className="truncate">{label}</span>
    </div>
  );
}
