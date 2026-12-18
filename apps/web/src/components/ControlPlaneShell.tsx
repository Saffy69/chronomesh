"use client";

import {
  AlertTriangle,
  Code2,
  Compass,
  Keyboard,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChaosControlBar } from "@/components/ChaosControlBar";
import { ExecutionCanvas } from "@/components/dag/ExecutionCanvas";
import { InspectorDrawerShell } from "@/components/InspectorDrawerShell";
import { JudgeTourBanner } from "@/components/JudgeTourBanner";
import {
  RunActionButtons,
  RunComparisonStrip,
} from "@/components/RunExecutionControls";
import { RunHistoryDropdown } from "@/components/RunHistoryDropdown";
import {
  TelemetryHeader,
  type EngineConnectionState,
} from "@/components/TelemetryHeader";
import { ThemeToggle } from "@/components/ThemeProvider";
import { useRunStream } from "@/hooks/useRunStream";
import { fetchEngineHealth, getEngineBaseUrl } from "@/lib/api";
import { useRunStore } from "@/store/useRunStore";

const HEALTH_POLL_INTERVAL_MS = 15_000;
const MIN_INSPECTOR_PX = 320;
const MAX_INSPECTOR_PX = 680;
const DEFAULT_INSPECTOR_PX = 430;

interface ControlPlaneShellProps {
  tourOpen: boolean;
  onSetTourOpen: (next: boolean) => void;
  onOpenSdk: () => void;
  isFullscreen: boolean;
  onSetFullscreen: (next: boolean) => void;
}

export function ControlPlaneShell({
  tourOpen,
  onSetTourOpen,
  onOpenSdk,
  isFullscreen,
  onSetFullscreen,
}: ControlPlaneShellProps) {
  const [connection, setConnection] = useState<EngineConnectionState>({
    status: "connecting",
  });
  const [refreshing, setRefreshing] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorWidth, setInspectorWidth] = useState(DEFAULT_INSPECTOR_PX);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const bootstrappedRef = useRef(false);
  const dragStartRef = useRef<{ x: number; startW: number } | null>(null);
  const engineUrl = getEngineBaseUrl();

  const activeRunId = useRunStore((s) => s.activeRunId);
  const activeRunStatus = useRunStore((s) => s.runDetail?.run.status ?? null);
  const storeError = useRunStore((s) => s.error);
  const clearError = useRunStore((s) => s.clearError);
  const bootstrap = useRunStore((s) => s.bootstrap);

  useRunStream(activeRunId, activeRunStatus);

  useEffect(() => {
    setMounted(true);
  }, []);

  const checkHealth = useCallback(
    async (signal?: AbortSignal) => {
      setRefreshing(true);
      const startedAt = performance.now();
      try {
        const health = await fetchEngineHealth(signal);
        const latencyMs = Math.max(
          1,
          Math.round(performance.now() - startedAt),
        );
        setConnection({ status: "online", health, latencyMs });
        if (!bootstrappedRef.current) {
          bootstrappedRef.current = true;
          void bootstrap();
        }
      } catch (err) {
        if (signal?.aborted) return;
        const message =
          err instanceof Error ? err.message : "Unknown connection error";
        setConnection({ status: "offline", error: message });
      } finally {
        if (!signal?.aborted) {
          setRefreshing(false);
        }
      }
    },
    [bootstrap],
  );

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);
    const timer = window.setInterval(() => {
      void checkHealth();
    }, HEALTH_POLL_INTERVAL_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [checkHealth]);

  // Trigger smooth React Flow re-fit whenever fullscreen or inspector layout changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFitSignal((n) => n + 1);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [isFullscreen, inspectorOpen]);

  // Lock body scroll in fullscreen studio mode
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Keyboard shortcuts: Esc exits fullscreen, 'f' fits DAG, 'i' toggles inspector
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (isFullscreen) {
          onSetFullscreen(false);
        }
        return;
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "f" || e.key === "F") {
        setFitSignal((n) => n + 1);
      } else if (e.key === "i" || e.key === "I") {
        setInspectorOpen((prev) => !prev);
      } else if (e.key === "?") {
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen, onSetFullscreen, shortcutsOpen]);

  // Draggable vertical divider for resizing Inspector pane
  useEffect(() => {
    if (!isDraggingSplit) return;
    const handleMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const delta = start.x - e.clientX;
      const next = Math.max(
        MIN_INSPECTOR_PX,
        Math.min(MAX_INSPECTOR_PX, start.startW + delta),
      );
      setInspectorWidth(next);
    };
    const handleUp = () => {
      setIsDraggingSplit(false);
      dragStartRef.current = null;
      setFitSignal((n) => n + 1);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [isDraggingSplit]);

  const planeFrame = (
    <div
      className={`flex flex-col overflow-hidden border border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] transition-colors duration-300 ${
        isFullscreen
          ? "h-full w-full border-0 shadow-none"
          : "h-[clamp(740px,84vh,940px)] min-h-[660px] shadow-[var(--shadow-sheet)]"
      }`}
    >
      {/* Top 2px Cobalt Studio Accent Rule */}
      <div className="h-[2px] w-full shrink-0 bg-gradient-to-r from-[var(--cobalt)] via-[#38bdf8] to-[var(--emerald)]" />

      <TelemetryHeader
        connection={connection}
        engineUrl={engineUrl}
        onRefresh={() => void checkHealth()}
        refreshing={refreshing}
        rightActionsSlot={
          <div className="flex items-center gap-1.5">
            <RunHistoryDropdown />

            <button
              type="button"
              onClick={() => onSetTourOpen(!tourOpen)}
              aria-pressed={tourOpen}
              title="Toggle the 60-Second Interactive Judge Guided Tour"
              className={`flex h-7 cursor-pointer items-center gap-1.5 border px-2 font-mono text-[10.5px] font-medium transition-colors ${
                tourOpen
                  ? "border-[var(--cobalt)] bg-[var(--cobalt)] text-white"
                  : "border-[var(--line)] bg-[var(--paper)] text-[var(--body)] hover:border-[var(--line-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
              }`}
            >
              <Compass
                className={`h-3.5 w-3.5 ${tourOpen ? "text-white" : "text-[var(--cobalt)]"}`}
                aria-hidden="true"
              />
              <span className="hidden md:inline">60s Tour</span>
            </button>

            <button
              type="button"
              onClick={onOpenSdk}
              title="Inspect the real @mesh.node Python SDK source code"
              className="flex h-7 cursor-pointer items-center gap-1.5 border border-[var(--line)] bg-[var(--paper)] px-2 font-mono text-[10.5px] font-medium text-[var(--body)] transition-colors hover:border-[var(--cobalt)] hover:bg-[var(--cobalt-soft)] hover:text-[var(--cobalt)]"
            >
              <Code2
                className="h-3.5 w-3.5 text-[var(--cobalt)]"
                aria-hidden="true"
              />
              <span className="hidden xl:inline">@mesh.node</span>
            </button>

            <button
              type="button"
              onClick={() => setInspectorOpen((prev) => !prev)}
              aria-pressed={inspectorOpen}
              title={
                inspectorOpen
                  ? "Collapse Inspector Panel (I)"
                  : "Expand Inspector Panel (I)"
              }
              className="flex h-7 cursor-pointer items-center gap-1 border border-[var(--line)] bg-[var(--paper)] px-2 font-mono text-[10.5px] text-[var(--body)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
            >
              {inspectorOpen ? (
                <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <PanelRightOpen
                  className="h-3.5 w-3.5 text-[var(--cobalt)]"
                  aria-hidden="true"
                />
              )}
              <span className="hidden 2xl:inline">
                {inspectorOpen ? "Hide Pane" : "Inspector"}
              </span>
            </button>

            {isFullscreen && <ThemeToggle variant="compact" />}

            <button
              type="button"
              onClick={() => onSetFullscreen(!isFullscreen)}
              aria-pressed={isFullscreen}
              title={
                isFullscreen
                  ? "Exit Fullscreen Studio (Esc)"
                  : "Expand Control Plane to Fullscreen Studio"
              }
              className={`flex h-7 cursor-pointer items-center gap-1.5 border px-2.5 font-mono text-[10.5px] font-medium transition-colors ${
                isFullscreen
                  ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] hover:opacity-90"
                  : "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)] hover:bg-[var(--cobalt)] hover:text-white"
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Exit</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Fullscreen</span>
                </>
              )}
            </button>
          </div>
        }
      />

      <ChaosControlBar
        actionsSlot={
          <RunActionButtons engineOnline={connection.status === "online"} />
        }
        comparisonSlot={
          <RunComparisonStrip engineOnline={connection.status === "online"} />
        }
      />

      <JudgeTourBanner
        open={tourOpen}
        onClose={() => onSetTourOpen(false)}
        engineOnline={connection.status === "online"}
      />

      {connection.status === "offline" && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-4 py-1.5 font-mono text-[11px] text-[var(--crimson)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              Engine unreachable at{" "}
              <span className="font-semibold">{engineUrl}</span> —{" "}
              {connection.error}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={refreshing}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 border border-[var(--crimson-border)] bg-[var(--paper)] px-2 py-0.5 text-[10px] font-medium text-[var(--crimson)] transition-colors hover:opacity-85 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Reconnect
          </button>
        </div>
      )}

      {storeError && connection.status !== "offline" && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--amber-border)] bg-[var(--amber-soft)] px-4 py-1.5 font-mono text-[11px] text-[var(--amber)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle
              className="h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">{storeError}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error message"
            className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center transition-opacity hover:opacity-75"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <ExecutionCanvas
          fitSignal={fitSignal}
          isFullscreen={isFullscreen}
          inspectorOpen={inspectorOpen}
          onToggleFullscreen={() => onSetFullscreen(!isFullscreen)}
          onToggleInspector={() => setInspectorOpen((prev) => !prev)}
          onToggleShortcuts={() => setShortcutsOpen((prev) => !prev)}
        />

        {/* Draggable Split Resize Handle (Desktop only when inspector open) */}
        {inspectorOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize inspector panel width"
            onPointerDown={(e) => {
              e.preventDefault();
              dragStartRef.current = { x: e.clientX, startW: inspectorWidth };
              setIsDraggingSplit(true);
            }}
            className={`group hidden w-[5px] shrink-0 cursor-col-resize items-center justify-center bg-[var(--line)] transition-colors hover:bg-[var(--cobalt)] md:flex ${
              isDraggingSplit ? "bg-[var(--cobalt)]" : ""
            }`}
          >
            <span className="h-8 w-[1.5px] bg-[var(--mute)]/60 group-hover:bg-white" />
          </div>
        )}

        {inspectorOpen && (
          <InspectorDrawerShell
            connection={connection}
            engineUrl={engineUrl}
            widthPx={inspectorWidth}
            onClose={() => setInspectorOpen(false)}
          />
        )}

        {/* Keyboard Shortcuts Popover */}
        {shortcutsOpen && (
          <div
            role="dialog"
            aria-label="Control Plane Keyboard Shortcuts"
            className="absolute bottom-14 left-14 z-40 w-64 border border-[var(--line-strong)] bg-[var(--paper)] p-3.5 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink)]">
                <Keyboard className="h-3.5 w-3.5 text-[var(--cobalt)]" />
                Studio Shortcuts
              </span>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="cursor-pointer text-[var(--mute)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2.5 space-y-1.5 font-mono text-[11px]">
              {[
                { key: "F", desc: "Fit full DAG to screen" },
                { key: "I", desc: "Toggle Inspector pane" },
                { key: "Esc", desc: "Exit Fullscreen Studio" },
                { key: "?", desc: "Toggle shortcuts help" },
              ].map((s) => (
                <div
                  key={s.key}
                  className="flex items-center justify-between text-[var(--body)]"
                >
                  <span>{s.desc}</span>
                  <kbd className="border border-[var(--line-strong)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink)]">
                    {s.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );

  return (
    <section
      id="control-plane"
      aria-label="Live ChronoMesh Time-Travel Control Plane"
      className="border-t border-[var(--line)] px-[var(--pad)] pt-[clamp(48px,6vw,84px)] pb-[16px]"
    >
      {/* Editorial Section Header */}
      <div className="mb-[26px] flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] px-3 py-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--cobalt)]" />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cobalt)]">
              Live Control Plane
            </span>
          </div>
          <h2
            className="cm-serif mt-3 text-[var(--ink)]"
            style={{
              fontSize: "clamp(32px, 3.8vw, 54px)",
              lineHeight: 0.98,
            }}
          >
            Inspect, Fork &amp; Self-Heal Live
          </h2>
        </div>

        <div className="flex flex-col items-start gap-3 md:items-end">
          <p className="max-w-[33em] text-[15.5px] leading-[1.55] text-[var(--body)] md:text-right">
            Inject chaos faults across three live multi-agent workflows, watch
            parallel counterfactual forks race over SSE, or pop open{" "}
            <strong className="font-medium text-[var(--ink)]">
              Fullscreen Studio
            </strong>{" "}
            to explore the full graph edge-to-edge.
          </p>
          <button
            type="button"
            onClick={() => onSetFullscreen(true)}
            className="inline-flex cursor-pointer items-center gap-2 bg-[var(--ink)] px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--paper)] transition-colors hover:bg-[var(--cobalt)] hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Fullscreen Studio</span>
          </button>
        </div>
      </div>

      {/* Inline Frame vs Fullscreen Portal */}
      {isFullscreen && mounted ? (
        <>
          <div className="flex h-[240px] flex-col items-center justify-center gap-3 border border-dashed border-[var(--line-strong)] bg-[var(--surface)] text-center">
            <span className="font-mono text-[12px] text-[var(--body)]">
              Control Plane is open in Fullscreen Studio Mode.
            </span>
            <button
              type="button"
              onClick={() => onSetFullscreen(false)}
              className="cursor-pointer bg-[var(--cobalt)] px-4 py-1.5 font-mono text-[11px] font-medium text-white hover:bg-[var(--cobalt-hover)]"
            >
              Return to Inline View
            </button>
          </div>
          {createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="ChronoMesh Fullscreen Studio Control Plane"
              className="fixed inset-0 z-50 bg-[var(--paper)]"
            >
              {planeFrame}
            </div>,
            document.body,
          )}
        </>
      ) : (
        planeFrame
      )}
    </section>
  );
}
