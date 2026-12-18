"use client";

import { X } from "lucide-react";
import type { EngineConnectionState } from "@/components/TelemetryHeader";
import { ManualForkEditor } from "@/components/inspector/ManualForkEditor";
import { OracleScorecardTab } from "@/components/inspector/OracleScorecardTab";
import { PolicyDiffTab } from "@/components/inspector/PolicyDiffTab";
import { StateDiffTab } from "@/components/inspector/StateDiffTab";
import { useRunStore, type InspectorTab } from "@/store/useRunStore";

interface InspectorDrawerShellProps {
  connection: EngineConnectionState;
  engineUrl: string;
  widthPx?: number;
  onClose?: () => void;
}

export function InspectorDrawerShell({
  connection,
  engineUrl,
  widthPx = 430,
  onClose,
}: InspectorDrawerShellProps) {
  const activeTab = useRunStore((s) => s.activeInspectorTab);
  const setActiveTab = useRunStore((s) => s.setActiveInspectorTab);
  const runDetail = useRunStore((s) => s.runDetail);
  const policies = useRunStore((s) => s.policies);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);

  const scorecardCount = runDetail?.scorecards.length ?? 0;
  const activeScenarioId = runDetail?.run.scenario_id ?? selectedScenarioId;
  const activePolicyCount = policies.filter(
    (p) =>
      p.policy.enabled &&
      (!activeScenarioId || p.policy.scenario_id === activeScenarioId),
  ).length;

  const tabs: ReadonlyArray<{
    id: InspectorTab;
    label: string;
    badge?: number;
    badgeTone?: "blue" | "muted";
  }> = [
    { id: "state", label: "State & Diff" },
    {
      id: "oracle",
      label: "Oracle",
      badge: scorecardCount > 0 ? scorecardCount : undefined,
      badgeTone: "muted",
    },
    {
      id: "policies",
      label: "Policies",
      badge: activePolicyCount > 0 ? activePolicyCount : undefined,
      badgeTone: "blue",
    },
  ];

  return (
    <aside
      className="flex h-[46vh] w-full shrink-0 flex-col border-t border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] transition-colors duration-300 md:h-auto md:w-[var(--inspector-w)] md:border-t-0"
      style={
        {
          "--inspector-w": `${widthPx}px`,
        } as React.CSSProperties
      }
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--line)] bg-[var(--surface)] px-2">
        <div className="flex items-center">
          {tabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex h-11 cursor-pointer items-center gap-1.5 px-3 text-[12px] font-medium transition-colors ${
                  active
                    ? "text-[var(--ink)]"
                    : "text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0 font-mono text-[9px] tabular-nums ${
                      tab.badgeTone === "blue"
                        ? "bg-[var(--cobalt)] text-white"
                        : "border border-[var(--line)] bg-[var(--paper)] text-[var(--body)]"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
                {active && (
                  <span className="absolute right-2 bottom-0 left-2 h-[2px] bg-[var(--cobalt)]" />
                )}
              </button>
            );
          })}
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Collapse inspector panel"
            title="Collapse inspector panel (I)"
            className="flex h-7 w-7 cursor-pointer items-center justify-center text-[var(--mute)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {activeTab === "state" && (
          <StateDiffTab
            connection={connection}
            engineUrl={engineUrl}
            forkEditorSlot={<ManualForkEditor />}
          />
        )}

        {activeTab === "oracle" && <OracleScorecardTab />}

        {activeTab === "policies" && <PolicyDiffTab />}
      </div>
    </aside>
  );
}
