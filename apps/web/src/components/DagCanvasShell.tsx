"use client";

import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
} from "@xyflow/react";

const EMPTY_NODES: Node[] = [];
const EMPTY_EDGES: Edge[] = [];

const LEGEND_ITEMS = [
  { label: "Checkpointed / Promoted", color: "bg-emerald-500" },
  { label: "Breaker Tripped", color: "bg-red-500" },
  { label: "Counterfactual Fork", color: "bg-amber-500" },
  { label: "Pruned Branch", color: "bg-slate-600" },
] as const;

export function DagCanvasShell() {
  return (
    <ReactFlowProvider>
      <div className="relative flex-1 min-w-0 bg-[#090D16]">
        <ReactFlow
          nodes={EMPTY_NODES}
          edges={EMPTY_EDGES}
          fitView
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
        </ReactFlow>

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

        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="max-w-sm rounded-md border border-[#1E293B] bg-[#0D1320]/95 px-5 py-4 text-left">
            <div className="flex items-center justify-between border-b border-[#1E293B] pb-2.5">
              <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-slate-300">
                Execution Graph Idle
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
            <div className="mt-3 flex items-center justify-between border-t border-[#1E293B] pt-2.5 font-mono text-[10px] text-slate-500">
              <span>lane:0 main</span>
              <span>lane:1..3 forks</span>
              <span>append-only</span>
            </div>
          </div>
        </div>
      </div>
    </ReactFlowProvider>
  );
}
