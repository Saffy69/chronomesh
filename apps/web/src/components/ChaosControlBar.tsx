"use client";

import {
  AlertTriangle,
  Flame,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import type { ChaosFaultType, ScenarioSummary } from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

interface FaultMeta {
  id: ChaosFaultType;
  label: string;
  shortLabel: string;
  description: string;
  accent: "red" | "amber";
}

const FAULT_CATALOG: readonly FaultMeta[] = [
  {
    id: "schema_drift",
    label: "Schema Drift",
    shortLabel: "Schema Drift",
    description:
      "Mutates downstream tool schema fields/units mid-flight (e.g. amount_usd -> amount_cents) to trip the Schema Circuit Breaker.",
    accent: "red",
  },
  {
    id: "http_429_storm",
    label: "HTTP 429 Storm",
    shortLabel: "429 Storm",
    description:
      "Injects transient HTTP 429 rate-limit failures to test autonomous provider failover and backoff recovery.",
    accent: "amber",
  },
  {
    id: "context_poisoning",
    label: "Context Poisoning",
    shortLabel: "Context Poison",
    description:
      "Injects adversarial/noisy context bloat into agent memory to trigger context compaction and isolation.",
    accent: "amber",
  },
  {
    id: "idempotency_race",
    label: "Idempotency Race",
    shortLabel: "Idempotency Race",
    description:
      "Simulates duplicate write execution without an idempotency key to trigger deterministic write-safety guards.",
    accent: "red",
  },
] as const;

function formatScenarioChipLabel(scenario: ScenarioSummary): string {
  const map: Record<string, string> = {
    finops_refund: "FinOps Refund",
    sre_triage: "SRE Triage",
    sql_copilot: "SQL Copilot",
  };
  return map[scenario.scenario_id] ?? scenario.name;
}

function sameFaultSet(
  a: readonly ChaosFaultType[],
  b: readonly ChaosFaultType[],
): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

interface ChaosControlBarProps {
  actionsSlot?: ReactNode;
  comparisonSlot?: ReactNode;
}

export function ChaosControlBar({
  actionsSlot,
  comparisonSlot,
}: ChaosControlBarProps) {
  const scenarios = useRunStore((s) => s.scenarios);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const enabledFaults = useRunStore((s) => s.enabledFaults);
  const isLoadingInitial = useRunStore((s) => s.isLoadingInitial);
  const selectScenario = useRunStore((s) => s.selectScenario);
  const toggleFault = useRunStore((s) => s.toggleFault);
  const setEnabledFaults = useRunStore((s) => s.setEnabledFaults);

  const activeScenario =
    scenarios.find((s) => s.scenario_id === selectedScenarioId) ?? null;

  const supportedSet = new Set<ChaosFaultType>(
    activeScenario?.supported_faults ?? [],
  );
  const defaultFaults = activeScenario?.default_faults ?? [];
  const isCustomFaultSet =
    activeScenario !== null && !sameFaultSet(enabledFaults, defaultFaults);

  return (
    <section
      aria-label="Scenario and chaos fault controls"
      className="shrink-0 border-b border-[#e6e7ea] bg-[#f6f7f9]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
        {/* Left: Scenario Selector */}
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#2b8bf2]" aria-hidden="true" />
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-[#7b7f8a]">
              Scenario
            </span>
          </div>

          {isLoadingInitial && scenarios.length === 0 ? (
            <div className="flex items-center gap-1.5">
              <div className="h-8 w-28 animate-pulse border border-[#e6e7ea] bg-white" />
              <div className="h-8 w-24 animate-pulse border border-[#e6e7ea] bg-white" />
              <div className="h-8 w-24 animate-pulse border border-[#e6e7ea] bg-white" />
            </div>
          ) : (
            <div
              role="tablist"
              aria-label="Multi-agent scenarios"
              className="flex items-center gap-[3px] bg-[#2b8bf2] p-[3px]"
            >
              {scenarios.map((scenario) => {
                const selected = scenario.scenario_id === selectedScenarioId;
                return (
                  <button
                    key={scenario.scenario_id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    title={`${scenario.name} (${scenario.category}) — ${scenario.description}`}
                    onClick={() => selectScenario(scenario.scenario_id)}
                    className={`flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      selected
                        ? "bg-white text-[#14161c]"
                        : "text-white/90 hover:bg-white/15 hover:text-white"
                    }`}
                  >
                    <span className="whitespace-nowrap">
                      {formatScenarioChipLabel(scenario)}
                    </span>
                    <span
                      className={`hidden font-mono text-[9px] uppercase xl:inline ${
                        selected ? "text-[#2b8bf2]" : "text-white/75"
                      }`}
                    >
                      {scenario.nodes.length}n
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <span
            className="hidden h-4 w-px bg-[#e6e7ea] lg:inline-block"
            aria-hidden="true"
          />

          {/* Center: 1-Click Chaos Fault Injection Bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="mr-0.5 flex items-center gap-1">
              <Flame
                className={`h-3.5 w-3.5 ${
                  enabledFaults.length > 0 ? "text-[#dc2626]" : "text-[#7b7f8a]"
                }`}
                aria-hidden="true"
              />
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-[#7b7f8a]">
                Chaos
              </span>
            </div>

            {FAULT_CATALOG.map((fault) => {
              const isSupported =
                activeScenario === null || supportedSet.has(fault.id);
              const isEnabled = enabledFaults.includes(fault.id);
              const activeClasses =
                fault.accent === "red"
                  ? "border-[#fca5a5] bg-[#fef2f2] text-[#b91c1c] hover:border-[#f87171]"
                  : "border-[#fcd34d] bg-[#fffbeb] text-[#b45309] hover:border-[#f59e0b]";
              const dotClasses =
                fault.accent === "red" ? "bg-[#dc2626]" : "bg-[#d97706]";

              return (
                <button
                  key={fault.id}
                  type="button"
                  aria-pressed={isEnabled}
                  disabled={!isSupported}
                  onClick={() => toggleFault(fault.id)}
                  title={
                    isSupported
                      ? fault.description
                      : `${fault.label} is not wired for ${activeScenario?.name ?? "this scenario"}. Switch scenarios to test this fault.`
                  }
                  className={`flex items-center gap-1.5 border px-2 py-1 font-mono text-[11px] transition-colors ${
                    !isSupported
                      ? "cursor-not-allowed border-[#e6e7ea] bg-[#f6f7f9] text-[#b0b4be] opacity-60"
                      : isEnabled
                        ? `cursor-pointer ${activeClasses}`
                        : "cursor-pointer border-[#e6e7ea] bg-white text-[#555963] hover:border-[#cfd1d6] hover:text-[#14161c]"
                  }`}
                >
                  {isEnabled ? (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${dotClasses}`}
                      aria-hidden="true"
                    />
                  ) : fault.accent === "red" ? (
                    <ShieldAlert
                      className="h-3 w-3 text-[#7b7f8a]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Zap
                      className="h-3 w-3 text-[#7b7f8a]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="whitespace-nowrap">{fault.shortLabel}</span>
                </button>
              );
            })}

            {isCustomFaultSet && (
              <button
                type="button"
                onClick={() => setEnabledFaults(defaultFaults)}
                title="Restore default chaos faults for this scenario"
                className="flex cursor-pointer items-center gap-1 border border-[#e6e7ea] bg-white px-1.5 py-1 font-mono text-[10px] text-[#555963] transition-colors hover:border-[#cfd1d6] hover:text-[#14161c]"
              >
                <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                Default
              </button>
            )}

            {activeScenario && enabledFaults.length === 0 && (
              <span
                title="No faults armed — workflow will execute cleanly without fault injection"
                className="hidden items-center gap-1 font-mono text-[10px] text-[#7b7f8a] 2xl:inline-flex"
              >
                <AlertTriangle className="h-3 w-3 text-[#7b7f8a]" />
                Clean run
              </span>
            )}
          </div>
        </div>

        {/* Right: Execute & Re-Run Controls */}
        {actionsSlot && (
          <div className="flex shrink-0 items-center gap-2">{actionsSlot}</div>
        )}
      </div>

      {/* Optional Run #1 vs Run #2 Self-Healing Telemetry Comparison Strip */}
      {comparisonSlot}
    </section>
  );
}
