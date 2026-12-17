"use client";

import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import type { LaneHeaderFlowNode } from "@/lib/dagLayout";

function LaneHeaderNodeComponent({ data }: NodeProps<LaneHeaderFlowNode>) {
  const accentColor =
    data.outcome === "promoted"
      ? "border-emerald-500/40 bg-emerald-500/5 text-emerald-300"
      : data.outcome === "rejected"
        ? "border-slate-800 bg-[#0D1320]/70 text-slate-500"
        : data.outcome === "failed"
          ? "border-rose-500/35 bg-rose-500/5 text-rose-300"
          : data.branchKind === "manual_fork"
            ? "border-violet-500/40 bg-violet-500/5 text-violet-300"
            : "border-[#1E293B] bg-[#0D1320]/90 text-slate-300";

  const dotColor =
    data.outcome === "promoted"
      ? "bg-emerald-400"
      : data.outcome === "rejected"
        ? "bg-slate-600"
        : data.outcome === "failed"
          ? "bg-rose-500"
          : data.branchKind === "manual_fork"
            ? "bg-violet-400"
            : "bg-slate-400";

  return (
    <div
      className={`pointer-events-none w-[164px] rounded border px-2.5 py-2 select-none ${accentColor}`}
    >
      <div className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
        <span className="truncate text-[11px] font-medium tracking-tight">
          {data.title}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-slate-500">
        <span className="truncate">{data.subtitle}</span>
        {data.outcome && (
          <span
            className={
              data.outcome === "promoted"
                ? "text-emerald-400"
                : data.outcome === "rejected"
                  ? "text-slate-600"
                  : "text-rose-400"
            }
          >
            {data.outcome === "rejected" ? "pruned" : data.outcome}
          </span>
        )}
      </div>
    </div>
  );
}

export const LaneHeaderNode = memo(LaneHeaderNodeComponent);
