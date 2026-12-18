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
      className="inline-flex cursor-pointer items-center gap-1 border border-[#e6e7ea] bg-white px-1.5 py-0.5 font-mono text-[9px] text-[#555963] transition-colors hover:border-[#cfd1d6] hover:text-[#14161c]"
    >
      {copied ? (
        <>
          <Check className="h-2.5 w-2.5 text-[#15803d]" />
          <span className="text-[#15803d]">Copied</span>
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
      <section className="border border-[#e6e7ea] bg-[#f6f7f9] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-[#2b8bf2]" />
            <h2 className="text-[13px] font-medium text-[#14161c]">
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
            className="inline-flex cursor-pointer items-center gap-1 border border-[#e6e7ea] bg-white px-1.5 py-0.5 font-mono text-[9px] text-[#555963] transition-colors hover:border-[#cfd1d6] hover:text-[#14161c] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-2.5 w-2.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Sync
          </button>
        </div>

        <p className="mt-1 text-[12px] leading-relaxed text-[#555963]">
          Typed JSON/YAML guardrails synthesized from winning counterfactual
          branches. Enabled policies hot-patch live runs automatically.
        </p>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 border border-[#e6e7ea] bg-white p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setScope("scenario")}
              className={`cursor-pointer px-2 py-0.5 transition-colors ${
                scope === "scenario"
                  ? "bg-[#2b8bf2] text-white"
                  : "text-[#555963] hover:text-[#14161c]"
              }`}
            >
              Scenario ({scenarioPolicies.length})
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`cursor-pointer px-2 py-0.5 transition-colors ${
                scope === "all"
                  ? "bg-[#2b8bf2] text-white"
                  : "text-[#555963] hover:text-[#14161c]"
              }`}
            >
              All ({policies.length})
            </button>
          </div>

          <span className="font-mono text-[10px] font-medium tabular-nums text-[#15803d]">
            {enabledCount} active
          </span>
        </div>
      </section>

      {/* Policy Cards */}
      {visiblePolicies.length === 0 ? (
        <div className="border border-dashed border-[#cfd1d6] bg-[#f6f7f9] px-3 py-6 text-center">
          <p className="font-mono text-[11px] text-[#555963]">
            No synthesized guardrail policies yet
            {scope === "scenario" && activeScenarioId
              ? ` for ${activeScenarioId}`
              : ""}
            .
          </p>
          <p className="mt-1 text-[12px] text-[#7b7f8a]">
            Trigger a fault-injected run to synthesize a hot-patched policy and
            regression test automatically.
          </p>
          {scope === "scenario" && policies.length > 0 && (
            <button
              type="button"
              onClick={() => setScope("all")}
              className="mt-3 cursor-pointer border border-[#e6e7ea] bg-white px-2.5 py-1 font-mono text-[10px] text-[#14161c] hover:border-[#2b8bf2] hover:text-[#2b8bf2]"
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
      className={`border bg-white p-3 transition-colors ${
        policy.enabled
          ? "border-[#86efac]"
          : "border-[#e6e7ea] opacity-75"
      }`}
    >
      {/* Top Row: Name, Version, Toggle Switch */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-[12.5px] font-medium text-[#14161c]">
              {policy.name}
            </h3>
            <span className="border border-[#e6e7ea] bg-[#f6f7f9] px-1.5 py-0 font-mono text-[9px] text-[#555963]">
              v{policy.version}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9px]">
            <span className="border border-[#bfdbfe] bg-[#eff6ff] px-1.5 py-0.5 text-[#1d4ed8]">
              {getPolicyTypeLabel(policy.policy_type)}
            </span>
            <span className="border border-[#e6e7ea] bg-[#f6f7f9] px-1.5 py-0.5 text-[#555963]">
              node:{policy.target_node_id}
            </span>
            {policy.source_breaker_reason && (
              <span className="border border-[#fecaca] bg-[#fef2f2] px-1.5 py-0.5 text-[#b91c1c]">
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
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center border transition-colors focus:outline-none focus:ring-2 focus:ring-[#2b8bf2]/40 disabled:opacity-50 ${
            policy.enabled
              ? "border-[#2b8bf2] bg-[#2b8bf2]"
              : "border-[#cfd1d6] bg-[#f6f7f9]"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transition-transform ${
              policy.enabled
                ? "translate-x-4 bg-white"
                : "translate-x-0.5 bg-[#7b7f8a]"
            }`}
          />
        </button>
      </div>

      <p className="mt-2 text-[12px] leading-relaxed text-[#555963]">
        {policy.description}
      </p>

      {/* Code Viewer Mode Selector */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-0.5 border border-[#e6e7ea] bg-[#f6f7f9] p-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setCodeView("diff")}
            className={`inline-flex cursor-pointer items-center gap-1 px-2 py-0.5 transition-colors ${
              codeView === "diff"
                ? "bg-[#2b8bf2] text-white"
                : "text-[#555963] hover:text-[#14161c]"
            }`}
          >
            <FileDiff className="h-2.5 w-2.5" />
            Diff
          </button>
          <button
            type="button"
            onClick={() => setCodeView("yaml")}
            className={`inline-flex cursor-pointer items-center gap-1 px-2 py-0.5 transition-colors ${
              codeView === "yaml"
                ? "bg-[#2b8bf2] text-white"
                : "text-[#555963] hover:text-[#14161c]"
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
            className={`inline-flex cursor-pointer items-center gap-1 px-2 py-0.5 transition-colors ${
              codeView === "pytest"
                ? "bg-[#2b8bf2] text-white"
                : "text-[#555963] hover:text-[#14161c]"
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
                className="inline-flex cursor-pointer items-center gap-1 border border-[#e6e7ea] bg-white px-1.5 py-0.5 font-mono text-[9px] text-[#555963] transition-colors hover:border-[#2b8bf2] hover:text-[#2b8bf2]"
              >
                <Download className="h-2.5 w-2.5" />
                .py
              </button>
            </>
          )}
        </div>
      </div>

      {/* Viewer Surface */}
      <div className="mt-2 overflow-hidden border border-[#e6e7ea] bg-[#f6f7f9]">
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
                ? "bg-[#e6e7ea]/60 text-[#7b7f8a]"
                : isAdd
                  ? "bg-[#ecfdf3] text-[#15803d]"
                  : isDel
                    ? "bg-[#fef2f2] text-[#b91c1c]"
                    : "text-[#555963]";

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
          <pre className="max-h-56 overflow-auto p-2.5 font-mono text-[10px] leading-relaxed text-[#14161c]">
            {yaml}
          </pre>
        )}

        {codeView === "pytest" && (
          <div className="max-h-60 overflow-auto p-2.5">
            {isLoadingRegression ? (
              <div className="flex items-center justify-center gap-2 py-5 font-mono text-[10px] text-[#555963]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2b8bf2]" />
                <span>Generating pytest regression suite…</span>
              </div>
            ) : regressionError ? (
              <p className="font-mono text-[10px] text-[#b91c1c]">
                {regressionError}
              </p>
            ) : regression ? (
              <pre className="font-mono text-[10px] leading-relaxed text-[#14161c]">
                {regression.pytest_code}
              </pre>
            ) : null}
          </div>
        )}
      </div>
    </article>
  );
}
