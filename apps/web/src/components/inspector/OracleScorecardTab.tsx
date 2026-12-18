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
        className: "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]",
        barClass: "bg-[var(--emerald)]",
        cardBorder: "border-[var(--emerald-border)]",
      };
    case "failed":
      return {
        label: "FAILED",
        className: "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]",
        barClass: "bg-[var(--crimson)]",
        cardBorder: "border-[var(--crimson-border)]",
      };
    case "rejected":
    default:
      return {
        label: "PRUNED",
        className: "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]",
        barClass: "bg-[var(--mute)]",
        cardBorder: "border-[var(--line)]",
      };
  }
}

function getCategoryStyle(category: OracleCheckResult["category"]): string {
  switch (category) {
    case "schema":
      return "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]";
    case "invariant":
      return "border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]";
    case "dry_run":
      return "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]";
    case "budget":
    default:
      return "border-[var(--line)] bg-[var(--surface)] text-[var(--body)]";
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
      <section className="border border-[var(--line)] bg-[var(--surface)] p-3.5">
        <div className="flex items-center gap-2">
          <Scale className="h-3.5 w-3.5 text-[var(--cobalt)]" />
          <h2 className="text-[13px] font-medium text-[var(--ink)]">
            Deterministic Verification Oracle
          </h2>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--body)]">
          Every counterfactual fork must clear hard schema, domain invariant,
          and sandbox dry-run gates before Pareto cost/latency ranking.
        </p>
        <div className="mt-3 border border-dashed border-[var(--line-strong)] bg-[var(--paper)] px-3 py-5 text-center font-mono text-[11px] text-[var(--mute)]">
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
      <section className="border border-[var(--line)] bg-[var(--surface)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--cobalt)]" />
            <h2 className="text-[13px] font-medium text-[var(--ink)]">
              Deterministic Oracle Summary
            </h2>
          </div>
          <span className="border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--body)]">
            {passedGateCount}/{sortedCards.length} gates passed
          </span>
        </div>

        {promoted ? (
          <div className="mt-2.5 border border-[var(--emerald-border)] bg-[var(--emerald-soft)] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Award className="h-3.5 w-3.5 shrink-0 text-[var(--emerald)]" />
                <span className="truncate font-mono text-[11px] font-semibold text-[var(--emerald)]">
                  {promoted.strategy_name}
                </span>
              </div>
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[var(--emerald)]">
                P={promoted.pareto_score.toFixed(2)}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-[var(--emerald)]">
              <span>{promoted.branch_id}</span>
              <span>
                {formatLatencyMs(promoted.latency_ms)} ·{" "}
                {formatCostUsd(promoted.cost_usd)}
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-2.5 border border-[var(--amber-border)] bg-[var(--amber-soft)] p-2.5 font-mono text-[10px] text-[var(--amber)]">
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
              className={`border bg-[var(--paper)] p-3 transition-colors ${
                isSelected
                  ? "border-[var(--cobalt)] ring-1 ring-[var(--cobalt)]"
                  : visuals.cardBorder
              }`}
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-medium text-[var(--ink)]">
                    {card.strategy_name}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--mute)]">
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
                    className="inline-flex cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)] transition-colors hover:border-[var(--cobalt)] hover:text-[var(--cobalt)]"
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
              <div className="mt-2.5 border border-[var(--line)] bg-[var(--surface)] p-2">
                <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                  <span className="text-[var(--body)]">
                    Pareto Score{" "}
                    <strong className="text-[var(--ink)]">
                      {card.pareto_score.toFixed(3)}
                    </strong>
                  </span>
                  <span className="text-[var(--body)]">
                    {formatLatencyMs(card.latency_ms)} ·{" "}
                    {formatCostUsd(card.cost_usd)}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[var(--line)]">
                  <div
                    className={`h-full transition-all duration-300 ${visuals.barClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {/* Check-by-Check Pass/Fail Matrix */}
              {card.checks.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--mute)]">
                    Verification Checks ({card.checks.length})
                  </div>
                  <div className="divide-y divide-[var(--line)] border border-[var(--line)] bg-[var(--surface)]">
                    {card.checks.map((check, idx) => (
                      <div
                        key={`${check.check_name}:${idx}`}
                        className="flex items-start gap-2 px-2.5 py-2"
                      >
                        {check.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--emerald)]" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--crimson)]" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] font-medium text-[var(--ink)]">
                              {check.check_name}
                            </span>
                            <span
                              className={`border px-1 py-0 font-mono text-[8px] uppercase tracking-wider ${getCategoryStyle(check.category)}`}
                            >
                              {check.category}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-[var(--body)]">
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
          ? "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
          : "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]"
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
