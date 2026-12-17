"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  FileDiff,
  FlaskConical,
  Loader2,
  RefreshCw,
  Shield,
} from "lucide-react";
import { fetchPolicyRegression } from "@/lib/api";
import type {
  PolicyResponse,
  PolicyType,
  RegressionExportResponse,
} from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

type PolicyCodeView = "diff" | "yaml" | "pytest";

function getPolicyTypeLabel(policyType: PolicyType): string {
  switch (policyType) {
    case "pre_tool_adapter":
      return "Pre-Tool Adapter";
    case "provider_failover":
      return "Provider Failover";
    case "context_compaction":
      return "Context Compaction";
    case "idempotency_guard":
      return "Idempotency Guard";
    case "sql_read_only_guard":
      return "SQL Read-Only Guard";
  }
}

function CopyCodeButton({
  text,
  label = "Copy",
}: {
  text: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      });
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#0D1320] px-1.5 py-0.5 font-mono text-[9px] text-slate-400 transition-colors hover:border-[#334155] hover:text-slate-200"
    >
      {copied ? (
        <>
          <Check className="h-2.5 w-2.5 text-emerald-400" />
          <span className="text-emerald-400">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-2.5 w-2.5" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/x-python;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function PolicyDiffTab() {
  const policies = useRunStore((s) => s.policies);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const runDetail = useRunStore((s) => s.runDetail);
  const togglePolicy = useRunStore((s) => s.togglePolicy);
  const refreshPolicies = useRunStore((s) => s.refreshPolicies);

  const [scope, setScope] = useState<"scenario" | "all">("scenario");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const activeScenarioId = runDetail?.run.scenario_id ?? selectedScenarioId;

  const scenarioPolicies = useMemo(
    () =>
      activeScenarioId
        ? policies.filter((p) => p.policy.scenario_id === activeScenarioId)
        : policies,
    [policies, activeScenarioId],
  );

  const visiblePolicies = useMemo(() => {
    const list = scope === "scenario" ? scenarioPolicies : policies;
    return [...list].sort((a, b) => {
      if (a.policy.enabled !== b.policy.enabled) {
        return a.policy.enabled ? -1 : 1;
      }
      return b.policy.version - a.policy.version;
    });
  }, [scope, scenarioPolicies, policies]);

  const enabledCount = useMemo(
    () => visiblePolicies.filter((p) => p.policy.enabled).length,
    [visiblePolicies],
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshPolicies();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Header & Filter Bar */}
      <section className="rounded-md border border-[#1E293B] bg-[#121A2B]/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-emerald-400" />
            <h2 className="text-[12px] font-medium text-slate-100">
              Guardrail Policy Registry
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              void handleRefresh();
            }}
            disabled={isRefreshing}
            title="Refresh policies from engine"
            className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 font-mono text-[9px] text-slate-400 transition-colors hover:border-[#334155] hover:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-2.5 w-2.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Sync
          </button>
        </div>

        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          Typed JSON/YAML guardrails synthesized from winning counterfactual
          branches. Enabled policies hot-patch live runs automatically.
        </p>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded border border-[#1E293B] bg-[#090D16] p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setScope("scenario")}
              className={`rounded px-2 py-0.5 transition-colors ${
                scope === "scenario"
                  ? "bg-[#121A2B] text-slate-100"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              Scenario ({scenarioPolicies.length})
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`rounded px-2 py-0.5 transition-colors ${
                scope === "all"
                  ? "bg-[#121A2B] text-slate-100"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              All ({policies.length})
            </button>
          </div>

          <span className="font-mono text-[10px] tabular-nums text-emerald-400">
            {enabledCount} active
          </span>
        </div>
      </section>

      {/* Policy Cards */}
      {visiblePolicies.length === 0 ? (
        <div className="rounded-md border border-dashed border-[#1E293B] bg-[#090D16] px-3 py-6 text-center">
          <p className="font-mono text-[11px] text-slate-400">
            No synthesized guardrail policies yet
            {scope === "scenario" && activeScenarioId
              ? ` for ${activeScenarioId}`
              : ""}
            .
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Trigger a fault-injected run to synthesize a hot-patched policy and
            regression test automatically.
          </p>
          {scope === "scenario" && policies.length > 0 && (
            <button
              type="button"
              onClick={() => setScope("all")}
              className="mt-3 rounded border border-[#1E293B] bg-[#121A2B] px-2.5 py-1 font-mono text-[10px] text-slate-300 hover:border-[#334155] hover:text-slate-100"
            >
              Show all {policies.length} policies
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {visiblePolicies.map((item) => (
            <PolicyCard
              key={item.policy.policy_id}
              item={item}
              onToggle={togglePolicy}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PolicyCard({
  item,
  onToggle,
}: {
  item: PolicyResponse;
  onToggle: (policyId: string, enabled: boolean) => Promise<void>;
}) {
  const { policy, yaml, unified_diff } = item;
  const [codeView, setCodeView] = useState<PolicyCodeView>("diff");
  const [isToggling, setIsToggling] = useState(false);
  const [regression, setRegression] = useState<RegressionExportResponse | null>(
    null,
  );
  const [isLoadingRegression, setIsLoadingRegression] = useState(false);
  const [regressionError, setRegressionError] = useState<string | null>(null);

  const handleToggle = async () => {
    if (isToggling) return;
    setIsToggling(true);
    try {
      await onToggle(policy.policy_id, !policy.enabled);
    } finally {
      setIsToggling(false);
    }
  };

  const handleSelectPytest = async () => {
    setCodeView("pytest");
    if (regression || isLoadingRegression) return;

    setIsLoadingRegression(true);
    setRegressionError(null);
    try {
      const exported = await fetchPolicyRegression(policy.policy_id);
      setRegression(exported);
    } catch (err) {
      setRegressionError(
        err instanceof Error
          ? err.message
          : "Failed to load regression fixture.",
      );
    } finally {
      setIsLoadingRegression(false);
    }
  };

  const diffLines = useMemo(() => unified_diff.split("\n"), [unified_diff]);

  return (
    <article
      className={`rounded-md border bg-[#121A2B]/65 p-3 transition-colors ${
        policy.enabled
          ? "border-emerald-500/35"
          : "border-[#1E293B] opacity-75"
      }`}
    >
      {/* Top Row: Name, Version, Toggle Switch */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-[12px] font-medium text-slate-100">
              {policy.name}
            </h3>
            <span className="rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0 font-mono text-[9px] text-slate-400">
              v{policy.version}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9px]">
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
              {getPolicyTypeLabel(policy.policy_type)}
            </span>
            <span className="rounded border border-[#1E293B] bg-[#090D16] px-1.5 py-0.5 text-slate-400">
              node:{policy.target_node_id}
            </span>
            {policy.source_breaker_reason && (
              <span className="rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-red-300">
                {policy.source_breaker_reason}
              </span>
            )}
          </div>
        </div>

        {/* Live Enable / Disable Toggle Switch */}
        <button
          type="button"
          role="switch"
          aria-checked={policy.enabled}
          aria-label={`Toggle policy ${policy.name}`}
          disabled={isToggling}
          onClick={() => {
            void handleToggle();
          }}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-400/50 disabled:opacity-50 ${
            policy.enabled
              ? "border-emerald-500/60 bg-emerald-500/30"
              : "border-[#334155] bg-[#090D16]"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
              policy.enabled
                ? "translate-x-4 bg-emerald-400"
                : "translate-x-0.5 bg-slate-500"
            }`}
          />
        </button>
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
        {policy.description}
      </p>

      {/* Code Viewer Mode Selector */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded border border-[#1E293B] bg-[#090D16] p-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setCodeView("diff")}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
              codeView === "diff"
                ? "bg-[#121A2B] text-slate-100"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <FileDiff className="h-2.5 w-2.5" />
            Diff
          </button>
          <button
            type="button"
            onClick={() => setCodeView("yaml")}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
              codeView === "yaml"
                ? "bg-[#121A2B] text-slate-100"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <Code2 className="h-2.5 w-2.5" />
            YAML
          </button>
          <button
            type="button"
            onClick={() => {
              void handleSelectPytest();
            }}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
              codeView === "pytest"
                ? "bg-[#121A2B] text-slate-100"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <FlaskConical className="h-2.5 w-2.5" />
            pytest
          </button>
        </div>

        <div className="flex items-center gap-1">
          {codeView === "diff" && <CopyCodeButton text={unified_diff} />}
          {codeView === "yaml" && <CopyCodeButton text={yaml} />}
          {codeView === "pytest" && regression && (
            <>
              <CopyCodeButton text={regression.pytest_code} />
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `test_regression_${policy.policy_id}_v${policy.version}.py`,
                    regression.pytest_code,
                  )
                }
                title="Download pytest regression test"
                className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#0D1320] px-1.5 py-0.5 font-mono text-[9px] text-slate-400 transition-colors hover:border-[#334155] hover:text-slate-200"
              >
                <Download className="h-2.5 w-2.5" />
                .py
              </button>
            </>
          )}
        </div>
      </div>

      {/* Viewer Surface */}
      <div className="mt-2 overflow-hidden rounded border border-[#1E293B] bg-[#090D16]">
        {codeView === "diff" && (
          <div className="max-h-56 overflow-auto py-1.5 font-mono text-[10px] leading-relaxed">
            {diffLines.map((line, idx) => {
              const isHeader =
                line.startsWith("---") ||
                line.startsWith("+++") ||
                line.startsWith("@@");
              const isAdd = !isHeader && line.startsWith("+");
              const isDel = !isHeader && line.startsWith("-");

              const lineClass = isHeader
                ? "bg-slate-900/70 text-slate-500"
                : isAdd
                  ? "bg-emerald-500/10 text-emerald-300"
                  : isDel
                    ? "bg-red-500/10 text-red-300"
                    : "text-slate-400";

              return (
                <div
                  key={idx}
                  className={`whitespace-pre px-2.5 ${lineClass}`}
                >
                  {line || " "}
                </div>
              );
            })}
          </div>
        )}

        {codeView === "yaml" && (
          <pre className="max-h-56 overflow-auto p-2.5 font-mono text-[10px] leading-relaxed text-slate-200">
            {yaml}
          </pre>
        )}

        {codeView === "pytest" && (
          <div className="max-h-60 overflow-auto p-2.5">
            {isLoadingRegression ? (
              <div className="flex items-center justify-center gap-2 py-5 font-mono text-[10px] text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>Generating pytest regression suite…</span>
              </div>
            ) : regressionError ? (
              <p className="font-mono text-[10px] text-red-400">
                {regressionError}
              </p>
            ) : regression ? (
              <pre className="font-mono text-[10px] leading-relaxed text-emerald-100/90">
                {regression.pytest_code}
              </pre>
            ) : null}
          </div>
        )}
      </div>
    </article>
  );
}
