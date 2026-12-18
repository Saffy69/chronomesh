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
      className="inline-flex cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
    >
      {copied ? (
        <>
          <Check className="h-2.5 w-2.5 text-[var(--emerald)]" />
          <span className="text-[var(--emerald)]">Copied</span>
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
      <section className="border border-[var(--line)] bg-[var(--surface)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-[var(--cobalt)]" />
            <h2 className="text-[13px] font-medium text-[var(--ink)]">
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
            className="inline-flex cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-2.5 w-2.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Sync
          </button>
        </div>

        <p className="mt-1 text-[12px] leading-relaxed text-[var(--body)]">
          Typed JSON/YAML guardrails synthesized from winning counterfactual
          branches. Enabled policies hot-patch live runs automatically.
        </p>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 border border-[var(--line)] bg-[var(--paper)] p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setScope("scenario")}
              className={`cursor-pointer px-2 py-0.5 transition-colors ${
                scope === "scenario"
                  ? "bg-[var(--cobalt)] text-white"
                  : "text-[var(--body)] hover:text-[var(--ink)]"
              }`}
            >
              Scenario ({scenarioPolicies.length})
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`cursor-pointer px-2 py-0.5 transition-colors ${
                scope === "all"
                  ? "bg-[var(--cobalt)] text-white"
                  : "text-[var(--body)] hover:text-[var(--ink)]"
              }`}
            >
              All ({policies.length})
            </button>
          </div>

          <span className="font-mono text-[10px] font-medium tabular-nums text-[var(--emerald)]">
            {enabledCount} active
          </span>
        </div>
      </section>

      {/* Policy Cards */}
      {visiblePolicies.length === 0 ? (
        <div className="border border-dashed border-[var(--line-strong)] bg-[var(--surface)] px-3 py-6 text-center">
          <p className="font-mono text-[11px] text-[var(--body)]">
            No synthesized guardrail policies yet
            {scope === "scenario" && activeScenarioId
              ? ` for ${activeScenarioId}`
              : ""}
            .
          </p>
          <p className="mt-1 text-[12px] text-[var(--mute)]">
            Trigger a fault-injected run to synthesize a hot-patched policy and
            regression test automatically.
          </p>
          {scope === "scenario" && policies.length > 0 && (
            <button
              type="button"
              onClick={() => setScope("all")}
              className="mt-3 cursor-pointer border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--cobalt)] hover:text-[var(--cobalt)]"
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
      className={`border bg-[var(--paper)] p-3 transition-colors ${
        policy.enabled
          ? "border-[var(--emerald-border)]"
          : "border-[var(--line)] opacity-75"
      }`}
    >
      {/* Top Row: Name, Version, Toggle Switch */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-[12.5px] font-medium text-[var(--ink)]">
              {policy.name}
            </h3>
            <span className="border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0 font-mono text-[9px] text-[var(--body)]">
              v{policy.version}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9px]">
            <span className="border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] px-1.5 py-0.5 text-[var(--cobalt)]">
              {getPolicyTypeLabel(policy.policy_type)}
            </span>
            <span className="border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--body)]">
              node:{policy.target_node_id}
            </span>
            {policy.source_breaker_reason && (
              <span className="border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-1.5 py-0.5 text-[var(--crimson)]">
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
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center border transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--cobalt)]/40 disabled:opacity-50 ${
            policy.enabled
              ? "border-[var(--cobalt)] bg-[var(--cobalt)]"
              : "border-[var(--line-strong)] bg-[var(--surface)]"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transition-transform ${
              policy.enabled
                ? "translate-x-4 bg-[var(--paper)]"
                : "translate-x-0.5 bg-[var(--mute)]"
            }`}
          />
        </button>
      </div>

      <p className="mt-2 text-[12px] leading-relaxed text-[var(--body)]">
        {policy.description}
      </p>

      {/* Code Viewer Mode Selector */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-0.5 border border-[var(--line)] bg-[var(--surface)] p-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setCodeView("diff")}
            className={`inline-flex cursor-pointer items-center gap-1 px-2 py-0.5 transition-colors ${
              codeView === "diff"
                ? "bg-[var(--cobalt)] text-white"
                : "text-[var(--body)] hover:text-[var(--ink)]"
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
                ? "bg-[var(--cobalt)] text-white"
                : "text-[var(--body)] hover:text-[var(--ink)]"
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
                ? "bg-[var(--cobalt)] text-white"
                : "text-[var(--body)] hover:text-[var(--ink)]"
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
                className="inline-flex cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--body)] transition-colors hover:border-[var(--cobalt)] hover:text-[var(--cobalt)]"
              >
                <Download className="h-2.5 w-2.5" />
                .py
              </button>
            </>
          )}
        </div>
      </div>

      {/* Viewer Surface */}
      <div className="mt-2 overflow-hidden border border-[var(--line)] bg-[var(--surface)]">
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
                ? "bg-[var(--line)]/60 text-[var(--mute)]"
                : isAdd
                  ? "bg-[var(--emerald-soft)] text-[var(--emerald)]"
                  : isDel
                    ? "bg-[var(--crimson-soft)] text-[var(--crimson)]"
                    : "text-[var(--body)]";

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
          <pre className="max-h-56 overflow-auto p-2.5 font-mono text-[10px] leading-relaxed text-[var(--ink)]">
            {yaml}
          </pre>
        )}

        {codeView === "pytest" && (
          <div className="max-h-60 overflow-auto p-2.5">
            {isLoadingRegression ? (
              <div className="flex items-center justify-center gap-2 py-5 font-mono text-[10px] text-[var(--body)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--cobalt)]" />
                <span>Generating pytest regression suite…</span>
              </div>
            ) : regressionError ? (
              <p className="font-mono text-[10px] text-[var(--crimson)]">
                {regressionError}
              </p>
            ) : regression ? (
              <pre className="font-mono text-[10px] leading-relaxed text-[var(--ink)]">
                {regression.pytest_code}
              </pre>
            ) : null}
          </div>
        )}
      </div>
    </article>
  );
}
