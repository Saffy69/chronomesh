"use client";

import {
  Check,
  Code2,
  Copy,
  FileCode2,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { fetchScenarioSource } from "@/lib/api";
import type { ScenarioSourceResponse, ScenarioSummary } from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

const PYTHON_KEYWORDS = new Set([
  "async",
  "await",
  "class",
  "def",
  "return",
  "if",
  "elif",
  "else",
  "for",
  "in",
  "while",
  "try",
  "except",
  "finally",
  "with",
  "as",
  "from",
  "import",
  "raise",
  "pass",
  "break",
  "continue",
  "and",
  "or",
  "not",
  "is",
  "None",
  "True",
  "False",
  "lambda",
  "yield",
]);

function formatShortScenario(scenario: ScenarioSummary): string {
  const map: Record<string, string> = {
    finops_refund: "FinOps Refund",
    sre_triage: "SRE Triage",
    sql_copilot: "SQL Copilot",
  };
  return map[scenario.scenario_id] ?? scenario.name;
}

function highlightPythonLine(line: string): ReactNode {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) {
    return <span className="text-[var(--mute)]">{line}</span>;
  }

  if (trimmed.startsWith("@")) {
    const leadingSpaces = line.length - trimmed.length;
    const indent = line.slice(0, leadingSpaces);
    const parenIdx = trimmed.indexOf("(");
    if (parenIdx === -1) {
      return (
        <>
          {indent}
          <span className="font-semibold text-[var(--emerald)]">{trimmed}</span>
        </>
      );
    }
    return (
      <>
        {indent}
        <span className="font-semibold text-[var(--emerald)]">
          {trimmed.slice(0, parenIdx)}
        </span>
        <span className="text-[var(--ink)]">{trimmed.slice(parenIdx)}</span>
      </>
    );
  }

  const tokenRegex =
    /(#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b[A-Za-z_][A-Za-z0-9_]*\b)|(\b\d+(?:\.\d+)?\b)/g;

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(line);
  let keyIdx = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <Fragment key={`t-${keyIdx++}`}>
          {line.slice(lastIndex, match.index)}
        </Fragment>,
      );
    }

    const [full, comment, str, ident, num] = match;
    if (comment) {
      nodes.push(
        <span key={`c-${keyIdx++}`} className="text-[var(--mute)]">
          {comment}
        </span>,
      );
    } else if (str) {
      nodes.push(
        <span key={`s-${keyIdx++}`} className="text-[var(--amber)]">
          {str}
        </span>,
      );
    } else if (ident) {
      if (PYTHON_KEYWORDS.has(ident)) {
        nodes.push(
          <span key={`k-${keyIdx++}`} className="font-medium text-[var(--cobalt)]">
            {ident}
          </span>,
        );
      } else if (
        ident === "mesh" ||
        ident === "ChronoMesh" ||
        ident === "NodeContext"
      ) {
        nodes.push(
          <span key={`m-${keyIdx++}`} className="font-medium text-[var(--emerald)]">
            {ident}
          </span>,
        );
      } else {
        nodes.push(<Fragment key={`i-${keyIdx++}`}>{ident}</Fragment>);
      }
    } else if (num) {
      nodes.push(
        <span key={`n-${keyIdx++}`} className="text-[#a78bfa]">
          {num}
        </span>,
      );
    } else {
      nodes.push(<Fragment key={`f-${keyIdx++}`}>{full}</Fragment>);
    }

    lastIndex = match.index + full.length;
    match = tokenRegex.exec(line);
  }

  if (lastIndex < line.length) {
    nodes.push(<Fragment key={`e-${keyIdx}`}>{line.slice(lastIndex)}</Fragment>);
  }

  return nodes.length > 0 ? nodes : " ";
}

interface SdkSourceDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function SdkSourceDrawer({ open, onClose }: SdkSourceDrawerProps) {
  const scenarios = useRunStore((s) => s.scenarios);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);

  const [viewingScenarioId, setViewingScenarioId] = useState<string>("");
  const [cache, setCache] = useState<Record<string, ScenarioSourceResponse>>(
    {},
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const firstDecoratorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const fallbackId = selectedScenarioId || scenarios[0]?.scenario_id || "";
    setViewingScenarioId(fallbackId);
  }, [open, selectedScenarioId, scenarios]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const loadSource = useCallback(
    async (scenarioId: string, force = false) => {
      if (!scenarioId) return;
      if (!force && cache[scenarioId]) {
        setError(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchScenarioSource(scenarioId);
        setCache((prev) => ({ ...prev, [scenarioId]: res }));
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to fetch scenario Python SDK source",
        );
      } finally {
        setLoading(false);
      }
    },
    [cache],
  );

  useEffect(() => {
    if (!open || !viewingScenarioId) return;
    void loadSource(viewingScenarioId);
  }, [open, viewingScenarioId, loadSource]);

  const activeSource = viewingScenarioId
    ? cache[viewingScenarioId] ?? null
    : null;

  const lines = useMemo(
    () => (activeSource ? activeSource.source_code.split("\n") : []),
    [activeSource],
  );

  const decoratorLineIndices = useMemo(() => {
    const indices: number[] = [];
    lines.forEach((line, idx) => {
      if (line.includes("@mesh.node")) {
        indices.push(idx);
      }
    });
    return indices;
  }, [lines]);

  const firstDecoratorIdx = decoratorLineIndices[0] ?? -1;

  const handleCopy = async () => {
    if (!activeSource) return;
    try {
      await navigator.clipboard.writeText(activeSource.source_code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted frames.
    }
  };

  const jumpToDecorator = () => {
    firstDecoratorRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Inspect @mesh.node Python SDK source"
      className="fixed inset-0 z-50 flex justify-end bg-[var(--ink)]/40 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-3xl flex-col border-l border-[var(--line)] bg-[var(--paper)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] bg-[var(--paper)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-[var(--cobalt)]" aria-hidden="true" />
              <h2 className="text-[15px] font-semibold tracking-tight text-[var(--ink)]">
                Inspect{" "}
                <span className="font-mono text-[var(--cobalt)]">@mesh.node</span>{" "}
                Python SDK
              </h2>
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--body)]">
              Live server-served Python source for each multi-agent workflow —
              drop-in decorator instrumentation with zero vendor lock-in.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Python SDK source viewer"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center border border-[var(--line)] bg-[var(--paper)] text-[var(--body)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scenario Switcher + File Metadata Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface)] px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-[3px] bg-[var(--cobalt)] p-[3px]">
            {scenarios.map((scenario) => {
              const selected = scenario.scenario_id === viewingScenarioId;
              return (
                <button
                  key={scenario.scenario_id}
                  type="button"
                  onClick={() => setViewingScenarioId(scenario.scenario_id)}
                  className={`cursor-pointer px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selected
                      ? "bg-[var(--paper)] text-[var(--ink)]"
                      : "text-white/90 hover:bg-[var(--paper)]/15 hover:text-white"
                  }`}
                >
                  {formatShortScenario(scenario)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {decoratorLineIndices.length > 0 && (
              <button
                type="button"
                onClick={jumpToDecorator}
                className="cursor-pointer border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2 py-1 font-mono text-[10px] font-medium text-[var(--emerald)] transition-colors hover:border-[var(--emerald-border)]"
              >
                {decoratorLineIndices.length} × @mesh.node ↓
              </button>
            )}

            <button
              type="button"
              disabled={!activeSource}
              onClick={() => void handleCopy()}
              className="flex cursor-pointer items-center gap-1.5 border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--ink)] disabled:opacity-40"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-[var(--emerald)]" />
                  <span className="text-[var(--emerald)]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3 text-[var(--mute)]" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* File Path Sub-bar */}
        {activeSource && (
          <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--paper)] px-5 py-1.5 font-mono text-[11px]">
            <div className="flex items-center gap-2 text-[var(--ink)]">
              <FileCode2
                className="h-3.5 w-3.5 text-[var(--mute)]"
                aria-hidden="true"
              />
              <span>apps/engine/app/scenarios/{activeSource.source_file}</span>
            </div>
            <span className="tabular-nums text-[10px] text-[var(--mute)]">
              {lines.length} lines · Python 3.12
            </span>
          </div>
        )}

        {/* Source Code Body */}
        <div className="min-h-0 flex-1 overflow-auto bg-[var(--surface)] px-0 py-3 font-mono text-[12px] leading-[1.6]">
          {loading && !activeSource ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-[var(--body)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--cobalt)]" />
              <span className="font-mono text-[11px]">
                Fetching scenario Python source from engine...
              </span>
            </div>
          ) : error ? (
            <div className="m-5 border border-[var(--crimson-border)] bg-[var(--crimson-soft)] p-4 text-[12px] text-[var(--crimson)]">
              <p className="font-medium">Unable to load scenario source</p>
              <p className="mt-1 font-mono text-[11px] text-[var(--crimson)]">
                {error}
              </p>
              <button
                type="button"
                onClick={() => void loadSource(viewingScenarioId, true)}
                className="mt-3 inline-flex cursor-pointer items-center gap-1.5 border border-[var(--crimson-border)] bg-[var(--paper)] px-2.5 py-1 font-mono text-[11px] text-[var(--crimson)] hover:bg-[var(--crimson-soft)]"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          ) : activeSource ? (
            <div className="min-w-max">
              {lines.map((line, idx) => {
                const isDecorator = line.includes("@mesh.node");
                return (
                  <div
                    key={idx}
                    ref={idx === firstDecoratorIdx ? firstDecoratorRef : null}
                    className={`flex px-4 ${
                      isDecorator
                        ? "border-l-2 border-[var(--cobalt)] bg-[var(--cobalt-soft)]"
                        : "border-l-2 border-transparent hover:bg-[var(--surface-2)]"
                    }`}
                  >
                    <span className="w-10 shrink-0 select-none pr-4 text-right tabular-nums text-[11px] text-[var(--mute)]">
                      {idx + 1}
                    </span>
                    <pre className="whitespace-pre text-[var(--ink)]">
                      {highlightPythonLine(line)}
                    </pre>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-[12px] text-[var(--mute)]">
              Select a scenario to inspect its Python SDK source.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
