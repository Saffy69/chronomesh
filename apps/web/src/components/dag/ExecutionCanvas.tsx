"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeMouseHandler,
} from "@xyflow/react";
import {
  Activity,
  Keyboard,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  Play,
  Radio,
  RefreshCw,
  Scan,
  WifiOff,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { ChronoEdge } from "@/components/dag/ChronoEdge";
import { LaneHeaderNode } from "@/components/dag/LaneHeaderNode";
import { SnapshotNode } from "@/components/dag/SnapshotNode";
import { buildDagLayout, type ChronoFlowNode } from "@/lib/dagLayout";
import { useRunStore, type StreamStatus } from "@/store/useRunStore";

const NODE_TYPES = {
  snapshot: SnapshotNode,
  laneHeader: LaneHeaderNode,
};

const EDGE_TYPES = {
  chrono: ChronoEdge,
};

const LEGEND_ITEMS = [
  { label: "Checkpointed", color: "bg-[var(--emerald)]" },
  { label: "Breaker Tripped", color: "bg-[var(--crimson)]" },
  { label: "Counterfactual", color: "bg-[var(--amber)]" },
  { label: "Manual Fork", color: "bg-[var(--cobalt)]" },
  { label: "Pruned", color: "bg-[var(--mute)]" },
] as const;

function streamBadgeProps(status: StreamStatus): {
  label: string;
  dotClass: string;
  textClass: string;
  borderClass: string;
  disconnected: boolean;
} {
  switch (status) {
    case "live":
      return {
        label: "SSE LIVE",
        dotClass: "bg-[var(--emerald)] animate-pulse",
        textClass: "text-[var(--emerald)]",
        borderClass: "border-[var(--emerald-border)]",
        disconnected: false,
      };
    case "connecting":
      return {
        label: "CONNECTING",
        dotClass: "bg-[var(--cobalt)] animate-pulse",
        textClass: "text-[var(--cobalt)]",
        borderClass: "border-[var(--cobalt-border)]",
        disconnected: false,
      };
    case "reconnecting":
      return {
        label: "RECONNECTING",
        dotClass: "bg-[var(--amber)] animate-pulse",
        textClass: "text-[var(--amber)]",
        borderClass: "border-[var(--amber-border)]",
        disconnected: true,
      };
    case "error":
      return {
        label: "DISCONNECTED",
        dotClass: "bg-[var(--crimson)]",
        textClass: "text-[var(--crimson)]",
        borderClass: "border-[var(--crimson-border)]",
        disconnected: true,
      };
    case "closed":
      return {
        label: "STREAM COMPLETE",
        dotClass: "bg-[var(--emerald)]",
        textClass: "text-[var(--ink)]",
        borderClass: "border-[var(--line)]",
        disconnected: false,
      };
    case "idle":
    default:
      return {
        label: "HYDRATED",
        dotClass: "bg-[var(--mute)]",
        textClass: "text-[var(--body)]",
        borderClass: "border-[var(--line)]",
        disconnected: false,
      };
  }
}

function minimapNodeColor(node: ChronoFlowNode): string {
  if (node.type === "laneHeader") return "transparent";
  switch (node.data.node.status) {
    case "promoted":
      return "#10b981";
    case "breaker_tripped":
      return "#ef4444";
    case "fork_running":
    case "running":
      return "#f59e0b";
    case "rejected":
      return "#64748b";
    case "failed":
      return "#f43f5e";
    case "healthy":
    default:
      return node.data.node.branch_kind === "manual_fork"
        ? "#3b82f6"
        : "#10b981";
  }
}

export interface ExecutionCanvasProps {
  fitSignal?: number;
  isFullscreen?: boolean;
  inspectorOpen?: boolean;
  onToggleFullscreen?: () => void;
  onToggleInspector?: () => void;
  onToggleShortcuts?: () => void;
}

function ExecutionCanvasInner({
  fitSignal = 0,
  isFullscreen = false,
  inspectorOpen = true,
  onToggleFullscreen,
  onToggleInspector,
  onToggleShortcuts,
}: ExecutionCanvasProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const runDetail = useRunStore((s) => s.runDetail);
  const activeRunId = useRunStore((s) => s.activeRunId);
  const selectedSnapshotId = useRunStore((s) => s.selectedSnapshotId);
  const streamStatus = useRunStore((s) => s.streamStatus);
  const activeNodeHint = useRunStore((s) => s.activeNodeHint);
  const scenarios = useRunStore((s) => s.scenarios);
  const selectedScenarioId = useRunStore((s) => s.selectedScenarioId);
  const enabledFaults = useRunStore((s) => s.enabledFaults);
  const isLoadingInitial = useRunStore((s) => s.isLoadingInitial);
  const isLaunchingRun = useRunStore((s) => s.isLaunchingRun);
  const isHydratingRun = useRunStore((s) => s.isHydratingRun);
  const selectSnapshot = useRunStore((s) => s.selectSnapshot);
  const hydrateRun = useRunStore((s) => s.hydrateRun);
  const refreshPolicies = useRunStore((s) => s.refreshPolicies);
  const launchRun = useRunStore((s) => s.launchRun);

  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const lastFitSignatureRef = useRef<string>("");

  const isLiveRun =
    runDetail?.run.status === "running" ||
    runDetail?.run.status === "healing" ||
    runDetail?.run.status === "pending";

  const layout = useMemo(
    () =>
      buildDagLayout({
        executionNodes: runDetail?.nodes ?? [],
        executionEdges: runDetail?.edges ?? [],
        scorecards: runDetail?.scorecards ?? [],
        breakerEvents: runDetail?.breaker_events ?? [],
        selectedSnapshotId,
        isLiveRun,
      }),
    [runDetail, selectedSnapshotId, isLiveRun],
  );

  const snapshotCount = runDetail?.nodes.length ?? 0;

  useEffect(() => {
    if (snapshotCount === 0) return;
    const signature = `${activeRunId ?? "none"}:${snapshotCount}:${layout.laneCount}`;
    if (signature === lastFitSignatureRef.current) return;
    lastFitSignatureRef.current = signature;

    const frame = window.requestAnimationFrame(() => {
      void fitView({
        padding: isFullscreen ? 0.2 : 0.26,
        duration: 300,
        maxZoom: isFullscreen ? 1.15 : 0.96,
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeRunId, snapshotCount, layout.laneCount, fitView, isFullscreen]);

  // Explicit external fit triggers (fullscreen toggle, inspector resize, 'F' shortcut)
  useEffect(() => {
    if (fitSignal === 0 || snapshotCount === 0) return;
    const frame = window.requestAnimationFrame(() => {
      void fitView({
        padding: isFullscreen ? 0.18 : 0.26,
        duration: 320,
        maxZoom: isFullscreen ? 1.18 : 0.96,
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitSignal, snapshotCount, fitView, isFullscreen]);

  const handleNodeClick: NodeMouseHandler<ChronoFlowNode> = (_event, node) => {
    if (node.type !== "snapshot") return;
    void selectSnapshot(node.id);
    if (!inspectorOpen) {
      onToggleInspector?.();
    }
  };

  const handleQuickRun = () => {
    const scenarioId = selectedScenarioId || scenarios[0]?.scenario_id;
    if (!scenarioId) return;
    void launchRun({
      scenario_id: scenarioId,
      chaos_config: {
        enabled_faults: enabledFaults,
        target_node_id: null,
        inject_on_attempt: 1,
      },
      load_active_policies: true,
      async_mode: true,
    });
  };

  const handleResync = () => {
    if (!activeRunId) return;
    void hydrateRun(activeRunId, { silent: false, keepSelection: true });
    void refreshPolicies();
  };

  const badge = streamBadgeProps(streamStatus);

  return (
    <div className="relative min-h-[340px] flex-1 min-w-0 bg-[var(--canvas-bg)] transition-colors duration-300">
      {/* Subtle radial observatory aura in the canvas center */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: isDark
            ? "radial-gradient(circle at 50% 42%, rgba(59, 130, 246, 0.08), transparent 65%)"
            : "radial-gradient(circle at 50% 42%, rgba(30, 86, 245, 0.04), transparent 65%)",
        }}
      />

      <ReactFlow
        nodes={layout.nodes}
        edges={layout.edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodeClick={handleNodeClick}
        minZoom={0.25}
        maxZoom={1.75}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: true }}
        className="bg-transparent"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.2}
          color={isDark ? "#233252" : "#c7d1e3"}
        />
        <Controls
          position="bottom-left"
          showInteractive={false}
          className="!hidden"
        />
        {snapshotCount > 0 && (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            bgColor={isDark ? "#0d1322" : "#ffffff"}
            maskColor={
              isDark
                ? "rgba(7, 11, 20, 0.72)"
                : "rgba(242, 245, 251, 0.76)"
            }
            nodeColor={minimapNodeColor}
            nodeStrokeColor="transparent"
            className="!rounded-none !border !border-[var(--line)]"
          />
        )}
      </ReactFlow>

      {/* Top-left topology legend */}
      <div className="pointer-events-none absolute top-3 left-3 hidden max-w-[calc(100%-290px)] flex-wrap items-center gap-x-3 gap-y-1 border border-[var(--line)] bg-[var(--paper)]/92 px-3 py-1.5 shadow-[var(--shadow-card)] backdrop-blur-md sm:flex">
        <span className="hidden font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--mute)] xl:inline">
          DAG Topology
        </span>
        <span
          className="hidden h-3 w-px bg-[var(--line)] xl:inline-block"
          aria-hidden="true"
        />
        {LEGEND_ITEMS.map((item) => (
          <div key={item.label} className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${item.color}`} />
            <span className="text-[11px] text-[var(--body)]">{item.label}</span>
          </div>
        ))}
      </div>

      {/* Top-right run & SSE status pill + Re-open inspector button when collapsed */}
      <div className="absolute top-3 right-3 flex items-center gap-2">
        {runDetail && (
          <div
            className={`flex items-center gap-2 border bg-[var(--paper)]/92 px-2.5 py-1.5 font-mono text-[10px] shadow-[var(--shadow-card)] backdrop-blur-md ${badge.borderClass} ${
              badge.disconnected ? "pointer-events-auto" : "pointer-events-none"
            }`}
          >
            {badge.disconnected ? (
              <WifiOff
                className="h-3 w-3 shrink-0 text-[var(--amber)]"
                aria-hidden="true"
              />
            ) : (
              <Radio
                className="h-3 w-3 shrink-0 text-[var(--mute)]"
                aria-hidden="true"
              />
            )}
            <span className="flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
              <span className={`font-medium ${badge.textClass}`}>
                {badge.label}
              </span>
            </span>
            {badge.disconnected && (
              <button
                type="button"
                onClick={handleResync}
                disabled={isHydratingRun}
                title="SSE stream interrupted — click to force REST snapshot resync"
                className="inline-flex cursor-pointer items-center gap-1 border border-[var(--amber-border)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-mono text-[9px] font-medium text-[var(--amber)] transition-colors hover:opacity-85 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-2.5 w-2.5 ${isHydratingRun ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                Resync
              </button>
            )}
            <span className="h-3 w-px bg-[var(--line)]" aria-hidden="true" />
            <span className="tabular-nums text-[var(--body)]">
              {snapshotCount} snaps · {layout.laneCount}{" "}
              {layout.laneCount === 1 ? "lane" : "lanes"}
            </span>
            {activeNodeHint && (
              <>
                <span className="h-3 w-px bg-[var(--line)]" aria-hidden="true" />
                <span className="flex items-center gap-1 text-[var(--cobalt)]">
                  <Activity className="h-3 w-3 animate-pulse" />
                  {activeNodeHint.nodeId}
                </span>
              </>
            )}
          </div>
        )}

        {!inspectorOpen && onToggleInspector && (
          <button
            type="button"
            onClick={onToggleInspector}
            title="Open Inspector Panel (I)"
            className="flex h-[30px] cursor-pointer items-center gap-1.5 border border-[var(--cobalt-border)] bg-[var(--paper)]/95 px-2.5 font-mono text-[10px] font-medium text-[var(--cobalt)] shadow-[var(--shadow-card)] backdrop-blur-md transition-colors hover:bg-[var(--cobalt)] hover:text-white"
          >
            <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Inspector</span>
          </button>
        )}
      </div>

      {/* Floating Frosted-Glass Studio Command Dock (Bottom-Center) */}
      <div className="absolute bottom-3.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 border border-[var(--line-strong)] bg-[var(--paper)]/92 p-1 shadow-[var(--shadow-card)] backdrop-blur-md">
        <button
          type="button"
          onClick={() => void zoomOut({ duration: 200 })}
          title="Zoom out"
          aria-label="Zoom out"
          className="flex h-7 w-7 cursor-pointer items-center justify-center text-[var(--body)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--ink)]"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void zoomIn({ duration: 200 })}
          title="Zoom in"
          aria-label="Zoom in"
          className="flex h-7 w-7 cursor-pointer items-center justify-center text-[var(--body)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--ink)]"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() =>
            void fitView({
              padding: isFullscreen ? 0.18 : 0.24,
              duration: 280,
              maxZoom: isFullscreen ? 1.18 : 1.0,
            })
          }
          title="Fit full DAG to screen (F)"
          aria-label="Fit full DAG to screen"
          className="flex h-7 cursor-pointer items-center gap-1 px-2 font-mono text-[10px] font-medium text-[var(--body)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--ink)]"
        >
          <Scan className="h-3.5 w-3.5 text-[var(--cobalt)]" />
          <span className="hidden sm:inline">Fit</span>
        </button>

        <span className="mx-0.5 h-4 w-px bg-[var(--line)]" aria-hidden="true" />

        {onToggleShortcuts && (
          <button
            type="button"
            onClick={onToggleShortcuts}
            title="Keyboard shortcuts (?)"
            aria-label="Show keyboard shortcuts"
            className="flex h-7 w-7 cursor-pointer items-center justify-center text-[var(--body)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--ink)]"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>
        )}

        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={
              isFullscreen ? "Exit Fullscreen (Esc)" : "Fullscreen Studio"
            }
            aria-label={
              isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen Studio"
            }
            className={`flex h-7 cursor-pointer items-center gap-1.5 px-2.5 font-mono text-[10px] font-medium transition-colors ${
              isFullscreen
                ? "bg-[var(--ink)] text-[var(--paper)] hover:opacity-90"
                : "bg-[var(--cobalt)] text-white hover:bg-[var(--cobalt-hover)]"
            }`}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3 w-3" />
                <span>Exit</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3 w-3" />
                <span>Fullscreen</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Empty / hydrating state overlay */}
      {snapshotCount === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <div className="pointer-events-auto w-full max-w-sm border border-[var(--line)] bg-[var(--paper)] px-5 py-4 text-left shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5">
              <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--ink)]">
                {(isLoadingInitial || isHydratingRun || isLaunchingRun) && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin text-[var(--cobalt)]"
                    aria-hidden="true"
                  />
                )}
                {isLoadingInitial
                  ? "Bootstrapping Control Plane"
                  : isLaunchingRun
                    ? "Launching Live Execution"
                    : isHydratingRun
                      ? "Hydrating Execution Graph"
                      : "Execution Graph Idle"}
              </span>
              <span className="font-mono text-[10px] text-[var(--mute)]">
                0 snapshots
              </span>
            </div>
            <p className="mt-2.5 text-[13px] leading-relaxed text-[var(--body)]">
              {isLoadingInitial
                ? "Loading multi-agent scenarios, persisted showcase traces, and active guardrail policies from the engine."
                : "Immutable SHA-256 checkpoints, circuit-breaker trips, and parallel counterfactual recovery lanes will render here as runs stream over SSE."}
            </p>
            {!isLoadingInitial && scenarios.length > 0 && (
              <div className="mt-3 flex items-center justify-between border-t border-[var(--line)] pt-3">
                <span className="font-mono text-[10px] text-[var(--mute)]">
                  {selectedScenarioId || scenarios[0]?.scenario_id}
                </span>
                <button
                  type="button"
                  onClick={handleQuickRun}
                  disabled={isLaunchingRun}
                  className="inline-flex cursor-pointer items-center gap-1.5 bg-[var(--cobalt)] px-3 py-1.5 font-mono text-[11px] font-medium text-white transition-colors hover:bg-[var(--cobalt-hover)] disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  {isLaunchingRun ? "Launching…" : "Execute Run"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ExecutionCanvas(props: ExecutionCanvasProps) {
  return (
    <ReactFlowProvider>
      <ExecutionCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
