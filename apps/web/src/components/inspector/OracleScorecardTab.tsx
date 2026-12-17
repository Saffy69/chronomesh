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
        className: "border-emerald-500/45 bg-emerald-500/15 text-emerald-300",
        barClass: "bg-emerald-400",
        cardBorder: "border-emerald-500/45",
      };
    case "failed":
      return {
        label: "FAILED",
        className: "border-rose-500/40 bg-rose-500/15 text-rose-300",
        barClass: "bg-rose-500",
        cardBorder: "border-rose-500/35",
      };
    case "rejected":
    default:
      return {
        label: "PRUNED",
        className: "border-slate-700 bg-slate-800/70 text-slate-400",
        barClass: "bg-slate-500",
        cardBorder: "border-[#1E293B]",
      };
  }
}

function getCategoryStyle(category: OracleCheckResult["category"]): string {
  switch (category) {
    case "schema":
      return "border-sky-500/30 bg-sky-500/10 text-sky-300";
    case "invariant":
      return "border-amber-500/30 bg-amber-500/10 text-amber-300";
    case "dry_run":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
    case "budget":
    default:
      return "border-violet-500/30 bg-violet-500/10 text-violet-300";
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
      <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/60 p-3.5">
        <div className="flex items-center gap-2">
          <Scale className="h-3.5 w-3.5 text-emerald-400" />
          <h2 className="text-[12px] font-medium text-slate-200">
            Deterministic Verification Oracle
          </h2>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
          Every counterfactual fork must clear hard schema, domain invariant,
          and sandbox dry-run gates before Pareto cost/latency ranking.
        </p>
        <div className="mt-3 rounded border border-dashed border-[#1E293B] bg-[#090D16] px-3 py-5 text-center font-mono text-[11px] text-slate-500">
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
      <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <h2 className="text-[12px] font-medium text-slate-100">
              Deterministic Oracle Summary
            </h2>
          </div>
          <span className="rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
            {passedGateCount}/{sortedCards.length} gates passed
          </span>
        </div>

        {promoted ? (
          <div className="mt-2.5 rounded border border-emerald-500/35 bg-emerald-500/10 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Award className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="truncate font-mono text-[11px] font-semibold text-emerald-200">
                  {promoted.strategy_name}
                </span>
              </div>
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-emerald-300">
                P={promoted.pareto_score.toFixed(2)}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-emerald-200/80">
              <span>{promoted.branch_id}</span>
              <span>
                {formatLatencyMs(promoted.latency_ms)} ·{" "}
                {formatCostUsd(promoted.cost_usd)}
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-2.5 rounded border border-amber-500/35 bg-amber-500/10 p-2.5 font-mono text-[10px] text-amber-200">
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
              className={`rounded-md border bg-[#121A2B]/60 p-3 transition-colors ${
                isSelected
                  ? "border-emerald-400/70 ring-1 ring-emerald-400/30"
                  : visuals.cardBorder
              }`}
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-medium text-slate-100">
                    {card.strategy_name}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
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
                    className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 font-mono text-[9px] text-slate-400 transition-colors hover:border-[#334155] hover:text-slate-200"
                  >
                    <Crosshair className="h-2.5 w-2.5" />
                    Focus
                  </button>
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${visuals.className}`}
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
              <div className="mt-2.5 rounded border border-[#1E293B] bg-[#090D16] p-2">
                <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                  <span className="text-slate-400">
                    Pareto Score{" "}
                    <strong className="text-slate-100">
                      {card.pareto_score.toFixed(3)}
                    </strong>
                  </span>
                  <span className="text-slate-400">
                    {formatLatencyMs(card.latency_ms)} ·{" "}
                    {formatCostUsd(card.cost_usd)}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1E293B]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${visuals.barClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {/* Check-by-Check Pass/Fail Matrix */}
              {card.checks.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="font-mono text-[9px] uppercase tracking-wider text-slate-500">
                    Verification Checks ({card.checks.length})
                  </div>
                  <div className="divide-y divide-[#1E293B] rounded border border-[#1E293B] bg-[#090D16]">
                    {card.checks.map((check, idx) => (
                      <div
                        key={`${check.check_name}:${idx}`}
                        className="flex items-start gap-2 px-2.5 py-2"
                      >
                        {check.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] font-medium text-slate-200">
                              {check.check_name}
                            </span>
                            <span
                              className={`rounded border px-1 py-0 font-mono text-[8px] uppercase tracking-wider ${getCategoryStyle(check.category)}`}
                            >
                              {check.category}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10px] leading-snug text-slate-400">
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
      className={`flex items-center justify-center gap-1 rounded border px-1.5 py-1 ${
        passed
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
          : "border-red-500/35 bg-red-500/10 text-red-300"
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
