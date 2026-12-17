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
import { Activity, Play, Radio } from "lucide-react";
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
  { label: "Checkpointed / Promoted", color: "bg-emerald-500" },
  { label: "Breaker Tripped", color: "bg-red-500" },
  { label: "Counterfactual Fork", color: "bg-amber-500" },
  { label: "Manual Fork", color: "bg-violet-500" },
  { label: "Pruned", color: "bg-slate-600" },
] as const;

function streamBadgeProps(status: StreamStatus): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  switch (status) {
    case "live":
      return {
        label: "SSE LIVE",
        dotClass: "bg-emerald-400 animate-pulse",
        textClass: "text-emerald-300",
      };
    case "connecting":
      return {
        label: "SSE CONNECTING",
        dotClass: "bg-amber-400 animate-pulse",
        textClass: "text-amber-300",
      };
    case "reconnecting":
      return {
        label: "RECONNECTING",
        dotClass: "bg-amber-400 animate-pulse",
        textClass: "text-amber-300",
      };
    case "error":
      return {
        label: "POLL FALLBACK",
        dotClass: "bg-red-400",
        textClass: "text-red-300",
      };
    case "closed":
      return {
        label: "STREAM COMPLETE",
        dotClass: "bg-emerald-500/80",
        textClass: "text-slate-300",
      };
    case "idle":
    default:
      return {
        label: "HYDRATED",
        dotClass: "bg-slate-500",
        textClass: "text-slate-400",
      };
  }
}

function minimapNodeColor(node: ChronoFlowNode): string {
  if (node.type === "laneHeader") return "transparent";
  switch (node.data.node.status) {
    case "promoted":
      return "#10B981";
    case "breaker_tripped":
      return "#EF4444";
    case "fork_running":
    case "running":
      return "#F59E0B";
    case "rejected":
      return "#334155";
    case "failed":
      return "#F43F5E";
    case "healthy":
    default:
      return node.data.node.branch_kind === "manual_fork"
        ? "#8B5CF6"
        : "#10B981";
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
  const isLaunchingRun = useRunStore((s) => s.isLaunchingRun);
  const isHydratingRun = useRunStore((s) => s.isHydratingRun);
  const selectSnapshot = useRunStore((s) => s.selectSnapshot);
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
      void fitView({ padding: 0.22, duration: 280, maxZoom: 1.05 });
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
      load_active_policies: true,
      async_mode: true,
    });
  };

  const badge = streamBadgeProps(streamStatus);

  return (
    <div className="relative flex-1 min-w-0 bg-[#090D16]">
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
        className="bg-[#090D16]"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="#1E293B"
        />
        <Controls position="bottom-left" showInteractive={false} />
        {snapshotCount > 0 && (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            bgColor="#0D1320"
            maskColor="rgba(9, 13, 22, 0.72)"
            nodeColor={minimapNodeColor}
            nodeStrokeColor="transparent"
            className="!rounded-md !border !border-[#1E293B]"
          />
        )}
      </ReactFlow>

      {/* Top-left topology legend */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-3 rounded border border-[#1E293B] bg-[#0D1320]/95 px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
          DAG Topology
        </span>
        <span className="h-3 w-px bg-[#1E293B]" aria-hidden="true" />
        {LEGEND_ITEMS.map((item) => (
          <div key={item.label} className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${item.color}`} />
            <span className="text-[11px] text-slate-400">{item.label}</span>
          </div>
        ))}
      </div>

      {/* Top-right run & SSE status pill */}
      {runDetail && (
        <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-2 rounded border border-[#1E293B] bg-[#0D1320]/95 px-2.5 py-1.5 font-mono text-[10px]">
          <Radio className="h-3 w-3 text-slate-500" />
          <span className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
            <span className={badge.textClass}>{badge.label}</span>
          </span>
          <span className="h-3 w-px bg-[#1E293B]" aria-hidden="true" />
          <span className="text-slate-400 tabular-nums">
            {snapshotCount} snaps · {layout.laneCount}{" "}
            {layout.laneCount === 1 ? "lane" : "lanes"}
          </span>
          {activeNodeHint && (
            <>
              <span className="h-3 w-px bg-[#1E293B]" aria-hidden="true" />
              <span className="flex items-center gap-1 text-amber-300">
                <Activity className="h-3 w-3 animate-pulse" />
                {activeNodeHint.nodeId}
              </span>
            </>
          )}
        </div>
      )}

      {/* Empty / hydrating state overlay */}
      {snapshotCount === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="pointer-events-auto max-w-sm rounded-md border border-[#1E293B] bg-[#0D1320]/95 px-5 py-4 text-left">
            <div className="flex items-center justify-between border-b border-[#1E293B] pb-2.5">
              <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-slate-300">
                {isHydratingRun || isLaunchingRun
                  ? "Hydrating Execution Graph"
                  : "Execution Graph Idle"}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                0 snapshots
              </span>
            </div>
            <p className="mt-2.5 text-[12px] leading-relaxed text-slate-400">
              Immutable SHA-256 checkpoints, circuit-breaker trips, and parallel
              counterfactual recovery lanes will render here as runs stream over
              SSE.
            </p>
            {scenarios.length > 0 && (
              <div className="mt-3 flex items-center justify-between border-t border-[#1E293B] pt-3">
                <span className="font-mono text-[10px] text-slate-500">
                  {selectedScenarioId || scenarios[0]?.scenario_id}
                </span>
                <button
                  type="button"
                  onClick={handleQuickRun}
                  disabled={isLaunchingRun}
                  className="inline-flex items-center gap-1.5 rounded border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 font-mono text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-50"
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
