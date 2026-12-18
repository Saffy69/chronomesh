"use client";

import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import type { LaneHeaderFlowNode } from "@/lib/dagLayout";

function LaneHeaderNodeComponent({ data }: NodeProps<LaneHeaderFlowNode>) {
  const accentColor =
    data.outcome === "promoted"
      ? "border-[#bbf7d0] bg-[#ecfdf3] text-[#14532d]"
      : data.outcome === "rejected"
        ? "border-[#e6e7ea] bg-white/80 text-[#7b7f8a]"
        : data.outcome === "failed"
          ? "border-[#fecdd3] bg-[#fff1f2] text-[#9f1239]"
          : data.branchKind === "manual_fork"
            ? "border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]"
            : "border-[#e6e7ea] bg-white text-[#14161c]";

  const dotColor =
    data.outcome === "promoted"
      ? "bg-[#15803d]"
      : data.outcome === "rejected"
        ? "bg-[#94a3b8]"
        : data.outcome === "failed"
          ? "bg-[#e11d48]"
          : data.branchKind === "manual_fork"
            ? "bg-[#2b8bf2]"
            : "bg-[#14161c]";

  return (
    <div
      className={`pointer-events-none w-[164px] border px-2.5 py-2 select-none ${accentColor}`}
    >
      <div className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
        <span className="truncate text-[11px] font-medium tracking-tight">
          {data.title}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-[#7b7f8a]">
        <span className="truncate">{data.subtitle}</span>
        {data.outcome && (
          <span
            className={
              data.outcome === "promoted"
                ? "font-semibold text-[#15803d]"
                : data.outcome === "rejected"
                  ? "text-[#7b7f8a]"
                  : "font-semibold text-[#e11d48]"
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
