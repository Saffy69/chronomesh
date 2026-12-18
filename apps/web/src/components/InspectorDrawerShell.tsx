"use client";

import type { EngineConnectionState } from "@/components/TelemetryHeader";
import { ManualForkEditor } from "@/components/inspector/ManualForkEditor";
import { OracleScorecardTab } from "@/components/inspector/OracleScorecardTab";
import { PolicyDiffTab } from "@/components/inspector/PolicyDiffTab";
import { StateDiffTab } from "@/components/inspector/StateDiffTab";
import { useRunStore, type InspectorTab } from "@/store/useRunStore";

interface InspectorDrawerShellProps {
  connection: EngineConnectionState;
  engineUrl: string;
}

export function InspectorDrawerShell({
  connection,
  engineUrl,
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
    <aside className="flex h-[46vh] w-full shrink-0 flex-col border-t border-[#e6e7ea] bg-white md:h-auto md:w-[380px] md:border-t-0 md:border-l lg:w-[440px]">
      <div className="flex h-11 shrink-0 items-center border-b border-[#e6e7ea] bg-[#f6f7f9] px-2">
        {tabs.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex h-11 cursor-pointer items-center gap-1.5 px-3 text-[12px] font-medium transition-colors ${
                active
                  ? "text-[#14161c]"
                  : "text-[#7b7f8a] hover:text-[#14161c]"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`px-1.5 py-0 font-mono text-[9px] tabular-nums ${
                    tab.badgeTone === "blue"
                      ? "bg-[#2b8bf2] text-white"
                      : "border border-[#e6e7ea] bg-white text-[#555963]"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
              {active && (
                <span className="absolute right-2 bottom-0 left-2 h-[2px] bg-[#2b8bf2]" />
              )}
            </button>
          );
        })}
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
