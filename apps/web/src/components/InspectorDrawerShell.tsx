"use client";

import { useState } from "react";
import type { EngineConnectionState } from "@/components/TelemetryHeader";
import { useRunStore } from "@/store/useRunStore";

type InspectorTab = "state" | "oracle" | "policies";

interface InspectorDrawerShellProps {
  connection: EngineConnectionState;
  engineUrl: string;
}

const TABS: ReadonlyArray<{ id: InspectorTab; label: string }> = [
  { id: "state", label: "State & Diff" },
  { id: "oracle", label: "Oracle" },
  { id: "policies", label: "Policies" },
];

export function InspectorDrawerShell({
  connection,
  engineUrl,
}: InspectorDrawerShellProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("state");
  const selectedSnapshotDetail = useRunStore((s) => s.selectedSnapshotDetail);
  const snapshot = selectedSnapshotDetail?.snapshot ?? null;

  return (
    <aside className="flex w-[360px] shrink-0 flex-col border-l border-[#1E293B] bg-[#0D1320] lg:w-[400px]">
      <div className="flex h-10 shrink-0 items-center border-b border-[#1E293B] px-2">
        {TABS.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative h-10 px-3 text-[12px] font-medium transition-colors ${
                active
                  ? "text-slate-100"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              {tab.label}
              {active && (
                <span className="absolute right-2 bottom-0 left-2 h-[1.5px] bg-emerald-400" />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === "state" && (
          <div className="space-y-4">
            <SectionCard
              title="Snapshot Inspector"
              subtitle="Select any node on the canvas to inspect its immutable checkpoint, JSON state delta, or fork manually."
            >
              <dl className="divide-y divide-[#1E293B] font-mono text-[11px]">
                <KeyValueRow
                  label="snapshot_id"
                  value={snapshot ? snapshot.snapshot_id : "—"}
                />
                <KeyValueRow
                  label="content_hash"
                  value={
                    snapshot
                      ? `sha256:${snapshot.content_hash.slice(0, 12)}`
                      : "sha256:…"
                  }
                  highlight={snapshot ? "emerald" : undefined}
                />
                <KeyValueRow
                  label="branch_id"
                  value={snapshot ? snapshot.branch_id : "main"}
                />
                <KeyValueRow
                  label="tool_call"
                  value={snapshot?.tool_call?.tool_name ?? "none"}
                />
                <KeyValueRow
                  label="state_delta"
                  value={
                    selectedSnapshotDetail
                      ? `${selectedSnapshotDetail.memory_diff.length} keys`
                      : "—"
                  }
                />
              </dl>
            </SectionCard>

            <SectionCard
              title="Engine Diagnostics"
              subtitle={`Live contract check against ${engineUrl}/healthz`}
            >
              {connection.status === "online" ? (
                <dl className="divide-y divide-[#1E293B] font-mono text-[11px]">
                  <KeyValueRow label="service" value={connection.health.service} />
                  <KeyValueRow label="env" value={connection.health.env} />
                  <KeyValueRow
                    label="db_journal_mode"
                    value={connection.health.db_journal_mode}
                    highlight="emerald"
                  />
                  <KeyValueRow
                    label="db_connected"
                    value={String(connection.health.db_connected)}
                    highlight={connection.health.db_connected ? "emerald" : "crimson"}
                  />
                  <KeyValueRow
                    label="fallback_enabled"
                    value={String(connection.health.deterministic_fallback_enabled)}
                  />
                </dl>
              ) : connection.status === "connecting" ? (
                <p className="font-mono text-[11px] text-amber-400">
                  Probing engine /healthz…
                </p>
              ) : (
                <div className="space-y-1.5">
                  <p className="font-mono text-[11px] text-red-400">
                    Unable to reach engine
                  </p>
                  <p className="font-mono text-[11px] break-all text-slate-500">
                    {connection.error}
                  </p>
                </div>
              )}
            </SectionCard>
          </div>
        )}

        {activeTab === "oracle" && (
          <SectionCard
            title="Deterministic Verification Oracle"
            subtitle="Every counterfactual branch must pass schema, invariant, and dry-run gates before Pareto cost/latency scoring."
          >
            <dl className="divide-y divide-[#1E293B] font-mono text-[11px]">
              <KeyValueRow label="schema_valid" value="pending" />
              <KeyValueRow label="invariants_passed" value="pending" />
              <KeyValueRow label="dry_run_passed" value="pending" />
              <KeyValueRow label="pareto_score" value="—" />
            </dl>
          </SectionCard>
        )}

        {activeTab === "policies" && (
          <SectionCard
            title="Guardrail Policy Registry"
            subtitle="Synthesized runtime adapters and guards appear here after a healed run and apply automatically on re-runs."
          >
            <div className="rounded border border-dashed border-[#1E293B] bg-[#090D16] px-3 py-4 text-center font-mono text-[11px] text-slate-500">
              No active guardrail policies
            </div>
          </SectionCard>
        )}
      </div>
    </aside>
  );
}

interface SectionCardProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

function SectionCard({ title, subtitle, children }: SectionCardProps) {
  return (
    <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/60 p-3.5">
      <h2 className="text-[12px] font-medium text-slate-200">{title}</h2>
      <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
        {subtitle}
      </p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

interface KeyValueRowProps {
  label: string;
  value: string;
  highlight?: "emerald" | "crimson";
}

function KeyValueRow({ label, value, highlight }: KeyValueRowProps) {
  const valueColor =
    highlight === "emerald"
      ? "text-emerald-400"
      : highlight === "crimson"
        ? "text-red-400"
        : "text-slate-300";

  return (
    <div className="flex items-center justify-between py-1.5">
      <dt className="text-slate-500">{label}</dt>
      <dd className={`tabular-nums ${valueColor}`}>{value}</dd>
    </div>
  );
}
