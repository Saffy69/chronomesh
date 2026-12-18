"use client";

import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import type { LaneHeaderFlowNode } from "@/lib/dagLayout";

function LaneHeaderNodeComponent({ data }: NodeProps<LaneHeaderFlowNode>) {
  const accentColor =
    data.outcome === "promoted"
      ? "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
      : data.outcome === "rejected"
        ? "border-[var(--line)] bg-[var(--paper)]/80 text-[var(--mute)]"
        : data.outcome === "failed"
          ? "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]"
          : data.branchKind === "manual_fork"
            ? "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]"
            : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)]";

  const dotColor =
    data.outcome === "promoted"
      ? "bg-[var(--emerald)]"
      : data.outcome === "rejected"
        ? "bg-[var(--mute)]"
        : data.outcome === "failed"
          ? "bg-[var(--crimson)]"
          : data.branchKind === "manual_fork"
            ? "bg-[var(--cobalt)]"
            : "bg-[var(--ink)]";

  return (
    <div
      className={`pointer-events-none w-[166px] border px-2.5 py-2 select-none ${accentColor}`}
    >
      <div className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
        <span className="truncate text-[11px] font-medium tracking-tight">
          {data.title}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-[var(--mute)]">
        <span className="truncate">{data.subtitle}</span>
        {data.outcome && (
          <span
            className={
              data.outcome === "promoted"
                ? "font-semibold text-[var(--emerald)]"
                : data.outcome === "rejected"
                  ? "text-[var(--mute)]"
                  : "font-semibold text-[var(--crimson)]"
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
