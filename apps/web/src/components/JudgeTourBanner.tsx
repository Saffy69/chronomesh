"use client";

import {
  ArrowRight,
  Check,
  ChevronRight,
  Compass,
  GitBranch,
  Play,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  computeScenarioRoiComparison,
  findLatestHealedRun,
} from "@/lib/roi";
import { useRunStore } from "@/store/useRunStore";

type TourStepId = 1 | 2 | 3 | 4;

interface JudgeTourBannerProps {
  open: boolean;
  onClose: () => void;
  engineOnline: boolean;
}

interface TourStepMeta {
  id: TourStepId;
  shortLabel: string;
  caption: string;
  done: boolean;
  accent: "red" | "blue" | "emerald";
}

export function JudgeTourBanner({
  open,
  onClose,
  engineOnline,
}: JudgeTourBannerProps) {
  const [activeStep, setActiveStep] = useState<TourStepId>(1);

  const scenarios = useRunStore((s) => s.scenarios);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const enabledFaults = useRunStore((s) => s.enabledFaults);
  const runs = useRunStore((s) => s.runs);
  const runDetail = useRunStore((s) => s.runDetail);
  const policies = useRunStore((s) => s.policies);
  const isLaunchingRun = useRunStore((s) => s.isLaunchingRun);
  const selectRun = useRunStore((s) => s.selectRun);
  const selectSnapshot = useRunStore((s) => s.selectSnapshot);
  const setActiveInspectorTab = useRunStore((s) => s.setActiveInspectorTab);
  const launchRun = useRunStore((s) => s.launchRun);

  const activeScenario = useMemo(
    () =>
      scenarios.find((s) => s.scenario_id === selectedScenarioId) ??
      scenarios[0] ??
      null,
    [scenarios, selectedScenarioId],
  );
  const scenarioId = activeScenario?.scenario_id ?? selectedScenarioId;

  const scenarioPolicies = useMemo(
    () =>
      policies.filter(
        (item) =>
          item.policy.enabled &&
          (!scenarioId || item.policy.scenario_id === scenarioId),
      ),
    [policies, scenarioId],
  );

  const latestHealedRun = useMemo(
    () => findLatestHealedRun(runs, scenarioId),
    [runs, scenarioId],
  );

  const comparison = useMemo(
    () =>
      computeScenarioRoiComparison(
        runs,
        scenarioId,
        runDetail?.run ?? null,
      ),
    [runs, scenarioId, runDetail],
  );

  const breakerSnapshot = useMemo(
    () =>
      runDetail?.nodes.find((n) => n.status === "breaker_tripped") ?? null,
    [runDetail],
  );

  const promotedSnapshot = useMemo(
    () =>
      runDetail?.nodes.find((n) => n.status === "promoted") ??
      runDetail?.nodes.find((n) => n.branch_kind === "counterfactual") ??
      null,
    [runDetail],
  );

  const hasFaultEvidence = Boolean(breakerSnapshot || latestHealedRun);
  const hasForkEvidence = Boolean(
    (runDetail && runDetail.scorecards.length > 0) || latestHealedRun,
  );
  const hasPolicyEvidence = scenarioPolicies.length > 0;
  const hasZeroRetryProof = Boolean(
    comparison && comparison.retriesSaved > 0,
  );

  const steps: readonly TourStepMeta[] = [
    {
      id: 1,
      shortLabel: "1. Fault",
      caption: hasFaultEvidence
        ? "Circuit Breaker intercepted a live contract violation before state corruption — inspect the diff in State & Diff."
        : "Launch a baseline run to trigger a live chaos fault and watch the Circuit Breaker halt corrupted state.",
      done: hasFaultEvidence,
      accent: "red",
    },
    {
      id: 2,
      shortLabel: "2. Fork",
      caption: hasForkEvidence
        ? "3 parallel counterfactual forks raced from the last clean SHA-256 checkpoint — inspect the deterministic Pareto winner in Oracle."
        : "After a breaker trips, ChronoMesh forks 3 parallel recovery branches and scores them with a deterministic Oracle.",
      done: hasForkEvidence,
      accent: "blue",
    },
    {
      id: 3,
      shortLabel: "3. Hot-Patch",
      caption: hasPolicyEvidence
        ? "Winning fork synthesized an inspectable YAML guardrail policy + pytest regression fixture — review or toggle it in Policies."
        : "Once a counterfactual fork wins, ChronoMesh synthesizes a structured guardrail policy with zero eval/exec.",
      done: hasPolicyEvidence,
      accent: "emerald",
    },
    {
      id: 4,
      shortLabel: "4. 0-Retry Re-Run",
      caption: hasZeroRetryProof
        ? "Re-run completed under the exact same chaos fault with 0 retries — compare latency & token savings in the telemetry bar."
        : hasPolicyEvidence
          ? "Click Step 4 to re-run under the exact same chaos fault and verify 0 retries with the hot-patched policy active."
          : "Once a policy is active, re-running under the same chaos fault proves 0-retry self-healing.",
      done: hasZeroRetryProof,
      accent: "emerald",
    },
  ];

  const handleSelectStep = async (stepId: TourStepId) => {
    setActiveStep(stepId);
    const faultsToUse =
      enabledFaults.length > 0
        ? enabledFaults
        : (activeScenario?.default_faults ?? []);

    if (stepId === 1) {
      setActiveInspectorTab("state");
      if (breakerSnapshot) {
        void selectSnapshot(breakerSnapshot.snapshot_id);
        return;
      }
      if (latestHealedRun) {
        if (runDetail?.run.run_id !== latestHealedRun.run_id) {
          await selectRun(latestHealedRun.run_id);
        }
        const refreshed = useRunStore.getState().runDetail;
        const tripped = refreshed?.nodes.find(
          (n) => n.status === "breaker_tripped",
        );
        if (tripped) {
          void selectSnapshot(tripped.snapshot_id);
        }
        return;
      }
      if (engineOnline && scenarioId && !isLaunchingRun) {
        void launchRun({
          scenario_id: scenarioId,
          chaos_config: {
            enabled_faults: faultsToUse,
            target_node_id: null,
            inject_on_attempt: 1,
          },
          load_active_policies: false,
          async_mode: true,
        });
      }
      return;
    }

    if (stepId === 2) {
      setActiveInspectorTab("oracle");
      if (promotedSnapshot && runDetail && runDetail.scorecards.length > 0) {
        void selectSnapshot(promotedSnapshot.snapshot_id);
        return;
      }
      if (latestHealedRun && runDetail?.run.run_id !== latestHealedRun.run_id) {
        await selectRun(latestHealedRun.run_id);
        const refreshed = useRunStore.getState().runDetail;
        const promoted =
          refreshed?.nodes.find((n) => n.status === "promoted") ??
          refreshed?.nodes.find((n) => n.branch_kind === "counterfactual");
        if (promoted) {
          void selectSnapshot(promoted.snapshot_id);
        }
      }
      return;
    }

    if (stepId === 3) {
      setActiveInspectorTab("policies");
      return;
    }

    if (comparison) {
      setActiveInspectorTab("state");
      if (runDetail?.run.run_id !== comparison.verificationRun.run_id) {
        await selectRun(comparison.verificationRun.run_id);
      }
      return;
    }

    if (engineOnline && scenarioId && !isLaunchingRun) {
      setActiveInspectorTab("state");
      void launchRun({
        scenario_id: scenarioId,
        chaos_config: {
          enabled_faults: faultsToUse,
          target_node_id: null,
          inject_on_attempt: 1,
        },
        load_active_policies: true,
        async_mode: true,
      });
    }
  };

  if (!open) return null;

  const currentMeta =
    steps.find((step) => step.id === activeStep) ?? steps[0];

  const handleNext = () => {
    const nextId: TourStepId =
      activeStep === 1 ? 2 : activeStep === 2 ? 3 : activeStep === 3 ? 4 : 1;
    void handleSelectStep(nextId);
  };

  return (
    <div
      role="region"
      aria-label="60-Second Interactive Judge Guided Tour"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#e6e7ea] bg-white px-4 py-2"
    >
      {/* Left: Tour label + 4 clickable steps */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 pr-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#14161c]">
          <Compass className="h-3.5 w-3.5 text-[#2b8bf2]" aria-hidden="true" />
          <span>60s Tour</span>
        </span>

        {steps.map((step, index) => {
          const isActive = step.id === activeStep;
          const activeClass =
            step.accent === "red"
              ? "border-[#fca5a5] bg-[#fef2f2] text-[#b91c1c]"
              : step.accent === "blue"
                ? "border-[#2b8bf2] bg-[#2b8bf2] text-white"
                : "border-[#86efac] bg-[#ecfdf3] text-[#15803d]";

          const StepIcon = step.done
            ? Check
            : step.id === 1
              ? ShieldAlert
              : step.id === 2
                ? GitBranch
                : step.id === 3
                  ? ShieldCheck
                  : Play;

          const iconColor =
            isActive && step.accent === "blue"
              ? "text-white"
              : step.done
                ? "text-[#15803d]"
                : step.accent === "red"
                  ? "text-[#dc2626]"
                  : step.accent === "blue"
                    ? "text-[#2b8bf2]"
                    : "text-[#15803d]";

          return (
            <div key={step.id} className="flex items-center gap-1">
              {index > 0 && (
                <ChevronRight
                  className="h-3 w-3 shrink-0 text-[#cfd1d6]"
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                onClick={() => void handleSelectStep(step.id)}
                disabled={isLaunchingRun && step.id === 4 && !comparison}
                className={`inline-flex cursor-pointer items-center gap-1.5 border px-2 py-0.5 font-mono text-[11px] transition-colors disabled:opacity-50 ${
                  isActive
                    ? activeClass
                    : step.done
                      ? "border-[#e6e7ea] bg-[#f6f7f9] text-[#14161c] hover:border-[#cfd1d6]"
                      : "border-[#e6e7ea] bg-white text-[#555963] hover:border-[#cfd1d6] hover:text-[#14161c]"
                }`}
              >
                <StepIcon
                  className={`h-3 w-3 shrink-0 ${iconColor}`}
                  aria-hidden="true"
                />
                <span>{step.shortLabel}</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Right: Contextual 1-line guide + Next + Dismiss */}
      <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5">
        {currentMeta && (
          <p className="hidden truncate text-[12px] text-[#555963] xl:block">
            {currentMeta.caption}
          </p>
        )}

        <button
          type="button"
          onClick={handleNext}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 border border-[#14161c] bg-[#14161c] px-2.5 py-0.5 font-mono text-[10px] font-medium text-white transition-colors hover:border-[#2b8bf2] hover:bg-[#2b8bf2]"
        >
          <span>{activeStep === 4 ? "Restart" : "Next"}</span>
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss guided tour"
          title="Dismiss guided tour (re-open anytime from the header)"
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center border border-transparent text-[#7b7f8a] transition-colors hover:border-[#e6e7ea] hover:bg-[#f6f7f9] hover:text-[#14161c]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
