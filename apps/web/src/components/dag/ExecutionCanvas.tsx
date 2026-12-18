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
import { Activity, Loader2, Play, Radio, RefreshCw, WifiOff } from "lucide-react";
import { ChronoEdge } from "@/components/dag/ChronoEdge";
import { LaneHeaderNode } from "@/components/dag/LaneHeaderNode";
import { SnapshotNode } from "@/components/dag/SnapshotNode";
import {
  buildDagLayout,
  type ChronoFlowNode,
} from "@/lib/dagLayout";
import { useRunStore, type StreamStatus } from "@/store/useRunStore";

const NODE_TYPES = {
  snapshot: SnapshotNode,
  laneHeader: LaneHeaderNode,
};

const EDGE_TYPES = {
  chrono: ChronoEdge,
};

const LEGEND_ITEMS = [
  { label: "Checkpointed / Promoted", color: "bg-[#15803d]" },
  { label: "Breaker Tripped", color: "bg-[#dc2626]" },
  { label: "Counterfactual Fork", color: "bg-[#d97706]" },
  { label: "Manual Fork", color: "bg-[#2b8bf2]" },
  { label: "Pruned", color: "bg-[#94a3b8]" },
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
        dotClass: "bg-[#15803d] animate-pulse",
        textClass: "text-[#15803d]",
        borderClass: "border-[#bbf7d0]",
        disconnected: false,
      };
    case "connecting":
      return {
        label: "SSE CONNECTING",
        dotClass: "bg-[#2b8bf2] animate-pulse",
        textClass: "text-[#1d4ed8]",
        borderClass: "border-[#bfdbfe]",
        disconnected: false,
      };
    case "reconnecting":
      return {
        label: "SSE RECONNECTING",
        dotClass: "bg-[#d97706] animate-pulse",
        textClass: "text-[#b45309]",
        borderClass: "border-[#fde68a]",
        disconnected: true,
      };
    case "error":
      return {
        label: "SSE DISCONNECTED",
        dotClass: "bg-[#dc2626]",
        textClass: "text-[#b91c1c]",
        borderClass: "border-[#fecaca]",
        disconnected: true,
      };
    case "closed":
      return {
        label: "STREAM COMPLETE",
        dotClass: "bg-[#15803d]",
        textClass: "text-[#14161c]",
        borderClass: "border-[#e6e7ea]",
        disconnected: false,
      };
    case "idle":
    default:
      return {
        label: "HYDRATED",
        dotClass: "bg-[#7b7f8a]",
        textClass: "text-[#555963]",
        borderClass: "border-[#e6e7ea]",
        disconnected: false,
      };
  }
}

function minimapNodeColor(node: ChronoFlowNode): string {
  if (node.type === "laneHeader") return "transparent";
  switch (node.data.node.status) {
    case "promoted":
      return "#15803d";
    case "breaker_tripped":
      return "#dc2626";
    case "fork_running":
    case "running":
      return "#d97706";
    case "rejected":
      return "#cbd5e1";
    case "failed":
      return "#e11d48";
    case "healthy":
    default:
      return node.data.node.branch_kind === "manual_fork"
        ? "#2b8bf2"
        : "#15803d";
  }
}

function ExecutionCanvasInner() {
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

  const { fitView } = useReactFlow();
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
      void fitView({ padding: 0.28, duration: 280, maxZoom: 0.96 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeRunId, snapshotCount, layout.laneCount, fitView]);

  const handleNodeClick: NodeMouseHandler<ChronoFlowNode> = (_event, node) => {
    if (node.type !== "snapshot") return;
    void selectSnapshot(node.id);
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
    <div className="relative min-h-[340px] flex-1 min-w-0 bg-[#f6f7f9]">
      <ReactFlow
        nodes={layout.nodes}
        edges={layout.edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodeClick={handleNodeClick}
        minZoom={0.35}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: true }}
        className="bg-[#f6f7f9]"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="#d5d8df"
        />
        <Controls position="bottom-left" showInteractive={false} />
        {snapshotCount > 0 && (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            bgColor="#ffffff"
            maskColor="rgba(246, 247, 249, 0.72)"
            nodeColor={minimapNodeColor}
            nodeStrokeColor="transparent"
            className="!rounded-none !border !border-[#e6e7ea]"
          />
        )}
      </ReactFlow>

      {/* Top-left topology legend */}
      <div className="pointer-events-none absolute top-3 left-3 hidden max-w-[calc(100%-260px)] flex-wrap items-center gap-x-3 gap-y-1 border border-[#e6e7ea] bg-white/95 px-3 py-1.5 backdrop-blur-xs sm:flex">
        <span className="hidden font-mono text-[10px] font-medium uppercase tracking-wider text-[#7b7f8a] xl:inline">
          DAG Topology
        </span>
        <span
          className="hidden h-3 w-px bg-[#e6e7ea] xl:inline-block"
          aria-hidden="true"
        />
        {LEGEND_ITEMS.map((item) => (
          <div key={item.label} className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${item.color}`} />
            <span className="text-[11px] text-[#555963]">{item.label}</span>
          </div>
        ))}
      </div>

      {/* Top-right run & SSE status pill */}
      {runDetail && (
        <div
          className={`absolute top-3 right-3 flex items-center gap-2 border bg-white/95 px-2.5 py-1.5 font-mono text-[10px] backdrop-blur-xs ${badge.borderClass} ${
            badge.disconnected ? "pointer-events-auto" : "pointer-events-none"
          }`}
        >
          {badge.disconnected ? (
            <WifiOff
              className="h-3 w-3 shrink-0 text-[#d97706]"
              aria-hidden="true"
            />
          ) : (
            <Radio
              className="h-3 w-3 shrink-0 text-[#7b7f8a]"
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
              className="inline-flex cursor-pointer items-center gap-1 border border-[#fde68a] bg-[#fffbeb] px-1.5 py-0.5 font-mono text-[9px] font-medium text-[#b45309] transition-colors hover:bg-[#fef3c7] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-2.5 w-2.5 ${isHydratingRun ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Resync
            </button>
          )}
          <span className="h-3 w-px bg-[#e6e7ea]" aria-hidden="true" />
          <span className="tabular-nums text-[#555963]">
            {snapshotCount} snaps · {layout.laneCount}{" "}
            {layout.laneCount === 1 ? "lane" : "lanes"}
          </span>
          {activeNodeHint && (
            <>
              <span className="h-3 w-px bg-[#e6e7ea]" aria-hidden="true" />
              <span className="flex items-center gap-1 text-[#2b8bf2]">
                <Activity className="h-3 w-3 animate-pulse" />
                {activeNodeHint.nodeId}
              </span>
            </>
          )}
        </div>
      )}

      {/* Empty / hydrating state overlay */}
      {snapshotCount === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <div className="pointer-events-auto w-full max-w-sm border border-[#e6e7ea] bg-white px-5 py-4 text-left shadow-[0_24px_48px_-24px_rgba(20,22,28,0.18)]">
            <div className="flex items-center justify-between border-b border-[#e6e7ea] pb-2.5">
              <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-wider text-[#14161c]">
                {(isLoadingInitial || isHydratingRun || isLaunchingRun) && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin text-[#2b8bf2]"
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
              <span className="font-mono text-[10px] text-[#7b7f8a]">
                0 snapshots
              </span>
            </div>
            <p className="mt-2.5 text-[13px] leading-relaxed text-[#555963]">
              {isLoadingInitial
                ? "Loading multi-agent scenarios, persisted showcase traces, and active guardrail policies from the engine."
                : "Immutable SHA-256 checkpoints, circuit-breaker trips, and parallel counterfactual recovery lanes will render here as runs stream over SSE."}
            </p>
            {!isLoadingInitial && scenarios.length > 0 && (
              <div className="mt-3 flex items-center justify-between border-t border-[#e6e7ea] pt-3">
                <span className="font-mono text-[10px] text-[#7b7f8a]">
                  {selectedScenarioId || scenarios[0]?.scenario_id}
                </span>
                <button
                  type="button"
                  onClick={handleQuickRun}
                  disabled={isLaunchingRun}
                  className="inline-flex cursor-pointer items-center gap-1.5 bg-[#2b8bf2] px-3 py-1.5 font-mono text-[11px] font-medium text-white transition-colors hover:bg-[#1f78dc] disabled:opacity-50"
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

export function ExecutionCanvas() {
  return (
    <ReactFlowProvider>
      <ExecutionCanvasInner />
    </ReactFlowProvider>
  );
}
