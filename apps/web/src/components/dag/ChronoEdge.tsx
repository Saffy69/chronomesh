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
      borderRadius: 12,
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

  let stroke = "var(--line-strong)";
  let strokeWidth = 1.6;
  let strokeDasharray: string | undefined;
  let opacity = 0.92;
  let pathClass = "";
  let badgeClass =
    "border-[var(--line)] bg-[var(--paper)] text-[var(--body)]";

  if (edgeKind === "rewind") {
    stroke = "var(--crimson)";
    strokeWidth = 1.85;
    strokeDasharray = "5 4";
    opacity = 0.96;
    pathClass = "cm-edge-dash";
    badgeClass =
      "border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]";
  } else if (edgeKind === "promoted_merge") {
    stroke = "var(--emerald)";
    strokeWidth = 2.3;
    opacity = 1;
    badgeClass =
      "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]";
  } else if (edgeKind === "manual_fork") {
    stroke = "var(--cobalt)";
    strokeWidth = 1.85;
    opacity = 0.96;
    badgeClass =
      "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]";
  } else if (edgeKind === "counterfactual_fork") {
    if (isPruned) {
      stroke = "var(--line-strong)";
      strokeWidth = 1.25;
      strokeDasharray = "4 4";
      opacity = 0.65;
      badgeClass =
        "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)]";
    } else if (branchOutcome === "promoted") {
      stroke = "var(--emerald)";
      strokeWidth = 2.1;
      opacity = 0.96;
      badgeClass =
        "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]";
    } else {
      stroke = "var(--amber)";
      strokeWidth = 1.8;
      strokeDasharray = isLiveActive ? "5 4" : undefined;
      pathClass = isLiveActive ? "cm-edge-dash" : "";
      opacity = 0.95;
      badgeClass =
        "border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]";
    }
  } else {
    if (isPruned) {
      stroke = "var(--line-strong)";
      strokeWidth = 1.25;
      strokeDasharray = "4 4";
      opacity = 0.65;
    } else if (branchOutcome === "promoted") {
      stroke = "var(--emerald)";
      strokeWidth = 2.1;
      opacity = 0.96;
    } else if (isLiveActive) {
      stroke = "var(--cobalt)";
      strokeWidth = 1.85;
      strokeDasharray = "5 4";
      pathClass = "cm-edge-dash";
    } else {
      stroke = "var(--mute)";
      strokeWidth = 1.5;
      opacity = 0.85;
    }
  }

  const showLabel =
    label !== null &&
    label.trim().length > 0 &&
    (edgeKind === "rewind" ||
      edgeKind === "promoted_merge" ||
      edgeKind === "manual_fork");

  const showPulseDot = isLiveActive || edgeKind === "promoted_merge";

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
        }}
      />

      {showPulseDot && (
        <circle
          r={edgeKind === "promoted_merge" ? 3.2 : 2.6}
          fill={
            edgeKind === "promoted_merge"
              ? "var(--emerald)"
              : "var(--cobalt)"
          }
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
            className={`nodrag nopan pointer-events-none absolute border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wide whitespace-nowrap ${badgeClass}`}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const ChronoEdge = memo(ChronoEdgeComponent);
