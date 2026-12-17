"use client";

import { memo } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  type EdgeProps,
} from "@xyflow/react";
import type { ChronoFlowEdge } from "@/lib/dagLayout";

interface EdgeGeometry {
  path: string;
  labelX: number;
  labelY: number;
}

function computeRewindArc(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
): EdgeGeometry {
  const span = Math.abs(sourceX - targetX);
  const archLift = Math.min(82, Math.max(46, span * 0.14));
  const topY = Math.min(sourceY, targetY) - archLift;
  const path = `M ${sourceX} ${sourceY} C ${sourceX} ${topY}, ${targetX} ${topY}, ${targetX} ${targetY}`;
  const labelX = (sourceX + targetX) / 2;
  const labelY = topY + 12;
  return { path, labelX, labelY };
}

function computePromotedMergeArc(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
): EdgeGeometry {
  const outerX = Math.max(sourceX, targetX) + 56;
  const path = `M ${sourceX} ${sourceY} C ${outerX} ${sourceY}, ${outerX} ${targetY}, ${targetX} ${targetY}`;
  const labelX = outerX - 8;
  const labelY = (sourceY + targetY) / 2;
  return { path, labelX, labelY };
}

function ChronoEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<ChronoFlowEdge>) {
  const edgeKind = data?.edgeKind ?? "sequential";
  const branchOutcome = data?.branchOutcome ?? null;
  const isLiveActive = data?.isLiveActive ?? false;
  const label = data?.label ?? null;

  let geometry: EdgeGeometry;
  if (edgeKind === "rewind") {
    geometry = computeRewindArc(sourceX, sourceY, targetX, targetY);
  } else if (edgeKind === "promoted_merge") {
    geometry = computePromotedMergeArc(sourceX, sourceY, targetX, targetY);
  } else if (
    edgeKind === "counterfactual_fork" ||
    edgeKind === "manual_fork"
  ) {
    const [path, labelX, labelY] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 16,
      offset: 24,
    });
    geometry = { path, labelX, labelY };
  } else {
    const [path, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
    });
    geometry = { path, labelX, labelY };
  }

  const isPruned =
    branchOutcome === "rejected" &&
    edgeKind !== "rewind" &&
    edgeKind !== "promoted_merge";

  let stroke = "#475569";
  let strokeWidth = 1.5;
  let strokeDasharray: string | undefined;
  let opacity = 0.9;
  let pathClass = "";
  let badgeClass =
    "border-[#1E293B] bg-[#0D1320]/95 text-slate-400";

  if (edgeKind === "rewind") {
    stroke = "#EF4444";
    strokeWidth = 1.75;
    strokeDasharray = "5 4";
    opacity = 0.95;
    pathClass = "cm-edge-dash";
    badgeClass = "border-red-500/40 bg-[#090D16]/95 text-red-300";
  } else if (edgeKind === "promoted_merge") {
    stroke = "#10B981";
    strokeWidth = 2.25;
    opacity = 1;
    badgeClass =
      "border-emerald-500/45 bg-[#090D16]/95 text-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.22)]";
  } else if (edgeKind === "manual_fork") {
    stroke = "#8B5CF6";
    strokeWidth = 1.75;
    opacity = 0.95;
    badgeClass = "border-violet-500/40 bg-[#090D16]/95 text-violet-300";
  } else if (edgeKind === "counterfactual_fork") {
    if (isPruned) {
      stroke = "#475569";
      strokeWidth = 1.25;
      strokeDasharray = "4 4";
      opacity = 0.45;
      badgeClass = "border-slate-800 bg-[#090D16]/85 text-slate-500";
    } else if (branchOutcome === "promoted") {
      stroke = "#10B981";
      strokeWidth = 2;
      opacity = 0.95;
      badgeClass = "border-emerald-500/40 bg-[#090D16]/95 text-emerald-300";
    } else {
      stroke = "#F59E0B";
      strokeWidth = 1.75;
      strokeDasharray = isLiveActive ? "5 4" : undefined;
      pathClass = isLiveActive ? "cm-edge-dash" : "";
      opacity = 0.9;
      badgeClass = "border-amber-500/40 bg-[#090D16]/95 text-amber-300";
    }
  } else {
    // sequential edge
    if (isPruned) {
      stroke = "#475569";
      strokeWidth = 1.25;
      strokeDasharray = "4 4";
      opacity = 0.45;
    } else if (branchOutcome === "promoted") {
      stroke = "#10B981";
      strokeWidth = 2;
      opacity = 0.95;
    } else if (isLiveActive) {
      stroke = "#F59E0B";
      strokeWidth = 1.75;
      strokeDasharray = "5 4";
      pathClass = "cm-edge-dash";
    } else {
      stroke = "#334155";
      strokeWidth = 1.6;
      opacity = 0.95;
    }
  }

  const showLabel =
    label !== null &&
    label.trim().length > 0 &&
    (edgeKind === "rewind" ||
      edgeKind === "promoted_merge" ||
      edgeKind === "manual_fork");

  const showPulseDot =
    isLiveActive || edgeKind === "promoted_merge";

  return (
    <>
      <BaseEdge
        id={id}
        path={geometry.path}
        className={pathClass}
        style={{
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity,
          filter:
            edgeKind === "promoted_merge"
              ? "drop-shadow(0 0 4px rgba(16, 185, 129, 0.38))"
              : undefined,
        }}
      />

      {showPulseDot && (
        <circle
          r={edgeKind === "promoted_merge" ? 3 : 2.5}
          fill={edgeKind === "promoted_merge" ? "#34D399" : "#FBBF24"}
          className="cm-edge-pulse-dot"
        >
          <animateMotion
            dur={edgeKind === "promoted_merge" ? "2.4s" : "1.4s"}
            repeatCount="indefinite"
            path={geometry.path}
          />
        </circle>
      )}

      {showLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              transform: `translate(-50%, -50%) translate(${geometry.labelX}px, ${geometry.labelY}px)`,
            }}
            className={`nodrag nopan pointer-events-none absolute rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wide whitespace-nowrap ${badgeClass}`}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const ChronoEdge = memo(ChronoEdgeComponent);
