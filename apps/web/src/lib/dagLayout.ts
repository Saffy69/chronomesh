import type { Edge, Node } from "@xyflow/react";
import type {
  BranchKind,
  BranchOutcome,
  BreakerEvent,
  EdgeKind,
  ExecutionEdge,
  ExecutionNode,
  OracleScorecard,
} from "@/lib/schemas";

export const NODE_WIDTH = 252;
export const NODE_HEIGHT = 114;
export const COL_STEP_X = 328;
export const LANE_STEP_Y = 178;
export const ORIGIN_X = 204;
export const ORIGIN_Y = 88;
export const LANE_LABEL_X = 16;
export const LANE_LABEL_WIDTH = 164;

export interface SnapshotNodeData extends Record<string, unknown> {
  node: ExecutionNode;
  scorecard: OracleScorecard | null;
  breakerEvent: BreakerEvent | null;
  branchOutcome: BranchOutcome | null;
  isSelected: boolean;
  isRewindTarget: boolean;
}

export interface LaneHeaderNodeData extends Record<string, unknown> {
  lane: number;
  branchId: string;
  branchKind: BranchKind;
  title: string;
  subtitle: string;
  outcome: BranchOutcome | null;
  paretoScore: number | null;
}

export interface ChronoEdgeData extends Record<string, unknown> {
  edgeKind: EdgeKind;
  label: string | null;
  branchOutcome: BranchOutcome | null;
  isLiveActive: boolean;
  sourceLane: number;
  targetLane: number;
}

export type SnapshotFlowNode = Node<SnapshotNodeData, "snapshot">;
export type LaneHeaderFlowNode = Node<LaneHeaderNodeData, "laneHeader">;
export type ChronoFlowNode = SnapshotFlowNode | LaneHeaderFlowNode;
export type ChronoFlowEdge = Edge<ChronoEdgeData, "chrono">;

export interface DagLayoutResult {
  nodes: ChronoFlowNode[];
  edges: ChronoFlowEdge[];
  laneCount: number;
}

function formatBranchTitle(
  branchId: string,
  branchKind: BranchKind,
  lane: number,
  scorecard: OracleScorecard | null,
): { title: string; subtitle: string } {
  if (branchKind === "main" || branchId === "main") {
    return { title: "Main Trunk", subtitle: "lane 0 · primary" };
  }

  if (branchKind === "manual_fork") {
    const clean = branchId
      .replace(/^manual_/, "")
      .replace(/_[0-9a-f]{6}$/i, "")
      .replace(/[-_]+/g, " ");
    return {
      title: clean.length > 0 ? clean : `Manual Fork ${lane}`,
      subtitle: `lane ${lane} · manual fork`,
    };
  }

  const forkLetter = String.fromCharCode(64 + Math.min(26, Math.max(1, lane)));
  if (scorecard) {
    return {
      title: `Fork ${forkLetter} · ${scorecard.strategy_name}`,
      subtitle: `lane ${lane} · pareto ${scorecard.pareto_score.toFixed(2)}`,
    };
  }

  return {
    title: `Fork ${forkLetter}`,
    subtitle: `lane ${lane} · counterfactual`,
  };
}

function deriveBranchOutcome(
  branchNodes: ExecutionNode[],
  scorecard: OracleScorecard | null,
): BranchOutcome | null {
  if (scorecard) return scorecard.outcome;
  if (branchNodes.some((n) => n.status === "promoted")) return "promoted";
  if (branchNodes.some((n) => n.status === "rejected")) return "rejected";
  if (branchNodes.some((n) => n.status === "failed")) return "failed";
  return null;
}

export interface BuildDagLayoutInput {
  executionNodes: ExecutionNode[];
  executionEdges: ExecutionEdge[];
  scorecards: OracleScorecard[];
  breakerEvents: BreakerEvent[];
  selectedSnapshotId: string | null;
  isLiveRun?: boolean;
}

/**
 * Pure deterministic layout projecting ChronoMesh ExecutionNodes & ExecutionEdges
 * into React Flow nodes and edges arranged in horizontal step columns and vertical
 * branch swimlanes with guaranteed zero node overlap.
 */
export function buildDagLayout({
  executionNodes,
  executionEdges,
  scorecards,
  breakerEvents,
  selectedSnapshotId,
  isLiveRun = false,
}: BuildDagLayoutInput): DagLayoutResult {
  if (executionNodes.length === 0) {
    return { nodes: [], edges: [], laneCount: 0 };
  }

  const scorecardByBranch = new Map<string, OracleScorecard>();
  for (const card of scorecards) {
    scorecardByBranch.set(card.branch_id, card);
  }

  const breakerBySnapshot = new Map<string, BreakerEvent>();
  for (const evt of breakerEvents) {
    breakerBySnapshot.set(evt.snapshot_id, evt);
  }

  const rewindTargets = new Set<string>();
  for (const edge of executionEdges) {
    if (edge.edge_kind === "rewind") {
      rewindTargets.add(edge.target_snapshot_id);
    }
  }

  // Group nodes by branch to determine stable lane metadata & outcomes.
  const nodesByBranch = new Map<string, ExecutionNode[]>();
  for (const node of executionNodes) {
    const list = nodesByBranch.get(node.branch_id);
    if (list) {
      list.push(node);
    } else {
      nodesByBranch.set(node.branch_id, [node]);
    }
  }

  const branchOutcomeMap = new Map<string, BranchOutcome | null>();
  for (const [branchId, branchNodes] of nodesByBranch.entries()) {
    branchOutcomeMap.set(
      branchId,
      deriveBranchOutcome(branchNodes, scorecardByBranch.get(branchId) ?? null),
    );
  }

  // Normalize lane indices to dense 0..N-1 in ascending order so there are never empty gaps.
  const uniqueLanes = Array.from(
    new Set(executionNodes.map((n) => n.branch_lane)),
  ).sort((a, b) => a - b);
  const denseLaneIndex = new Map<number, number>();
  uniqueLanes.forEach((rawLane, idx) => denseLaneIndex.set(rawLane, idx));

  // Stable sort: lane ascending, step_index ascending, snapshot_id tie-breaker.
  const sortedNodes = [...executionNodes].sort((a, b) => {
    if (a.branch_lane !== b.branch_lane) return a.branch_lane - b.branch_lane;
    if (a.step_index !== b.step_index) return a.step_index - b.step_index;
    return a.snapshot_id.localeCompare(b.snapshot_id);
  });

  const occupiedSlots = new Set<string>();
  const placedNodesById = new Map<
    string,
    { node: ExecutionNode; col: number; lane: number }
  >();
  const snapshotFlowNodes: SnapshotFlowNode[] = [];
  const laneFirstBranch = new Map<number, ExecutionNode>();

  for (const execNode of sortedNodes) {
    const lane = denseLaneIndex.get(execNode.branch_lane) ?? 0;
    if (!laneFirstBranch.has(lane)) {
      laneFirstBranch.set(lane, execNode);
    }

    let col = Math.max(0, execNode.step_index);
    while (occupiedSlots.has(`${lane}:${col}`)) {
      col += 1;
    }
    occupiedSlots.add(`${lane}:${col}`);

    const x = ORIGIN_X + col * COL_STEP_X;
    const y = ORIGIN_Y + lane * LANE_STEP_Y;

    placedNodesById.set(execNode.snapshot_id, { node: execNode, col, lane });

    const branchScorecard = scorecardByBranch.get(execNode.branch_id) ?? null;
    const isTerminalInBranch =
      branchScorecard?.snapshot_id === execNode.snapshot_id;

    snapshotFlowNodes.push({
      id: execNode.snapshot_id,
      type: "snapshot",
      position: { x, y },
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      draggable: false,
      selectable: true,
      selected: execNode.snapshot_id === selectedSnapshotId,
      data: {
        node: execNode,
        scorecard: isTerminalInBranch ? branchScorecard : null,
        breakerEvent: breakerBySnapshot.get(execNode.snapshot_id) ?? null,
        branchOutcome: branchOutcomeMap.get(execNode.branch_id) ?? null,
        isSelected: execNode.snapshot_id === selectedSnapshotId,
        isRewindTarget: rewindTargets.has(execNode.snapshot_id),
      },
    });
  }

  // Create non-interactive swimlane header nodes aligned to the left of each lane.
  const laneHeaderNodes: LaneHeaderFlowNode[] = [];
  for (let lane = 0; lane < uniqueLanes.length; lane += 1) {
    const sample = laneFirstBranch.get(lane);
    if (!sample) continue;
    const scorecard = scorecardByBranch.get(sample.branch_id) ?? null;
    const outcome = branchOutcomeMap.get(sample.branch_id) ?? null;
    const { title, subtitle } = formatBranchTitle(
      sample.branch_id,
      sample.branch_kind,
      lane,
      scorecard,
    );

    laneHeaderNodes.push({
      id: `lane-header-${lane}`,
      type: "laneHeader",
      position: {
        x: LANE_LABEL_X,
        y: ORIGIN_Y + lane * LANE_STEP_Y + 26,
      },
      width: LANE_LABEL_WIDTH,
      draggable: false,
      selectable: false,
      focusable: false,
      connectable: false,
      data: {
        lane,
        branchId: sample.branch_id,
        branchKind: sample.branch_kind,
        title,
        subtitle,
        outcome,
        paretoScore: scorecard?.pareto_score ?? null,
      },
    });
  }

  // Build typed custom React Flow edges with semantic handle routing.
  const flowEdges: ChronoFlowEdge[] = [];
  for (const edge of executionEdges) {
    const src = placedNodesById.get(edge.source_snapshot_id);
    const tgt = placedNodesById.get(edge.target_snapshot_id);
    if (!src || !tgt) continue;

    let sourceHandle = "right-source";
    let targetHandle = "left-target";

    if (edge.edge_kind === "rewind") {
      sourceHandle = "top-source";
      targetHandle = "top-target";
    } else if (
      edge.edge_kind === "counterfactual_fork" ||
      edge.edge_kind === "manual_fork"
    ) {
      sourceHandle = tgt.lane > src.lane ? "bottom-source" : "right-source";
      targetHandle = "left-target";
    } else if (edge.edge_kind === "promoted_merge") {
      sourceHandle = "right-source";
      targetHandle = "right-target";
    } else if (tgt.lane !== src.lane) {
      sourceHandle = tgt.lane > src.lane ? "bottom-source" : "top-source";
      targetHandle = "left-target";
    }

    const targetOutcome = branchOutcomeMap.get(tgt.node.branch_id) ?? null;
    const isLiveActive =
      isLiveRun &&
      (tgt.node.status === "running" || tgt.node.status === "fork_running");

    flowEdges.push({
      id: edge.edge_id,
      type: "chrono",
      source: edge.source_snapshot_id,
      target: edge.target_snapshot_id,
      sourceHandle,
      targetHandle,
      zIndex:
        edge.edge_kind === "promoted_merge"
          ? 20
          : edge.edge_kind === "rewind"
            ? 15
            : targetOutcome === "rejected"
              ? 1
              : 10,
      data: {
        edgeKind: edge.edge_kind,
        label: edge.label,
        branchOutcome: targetOutcome,
        isLiveActive,
        sourceLane: src.lane,
        targetLane: tgt.lane,
      },
    });
  }

  return {
    nodes: [...laneHeaderNodes, ...snapshotFlowNodes],
    edges: flowEdges,
    laneCount: uniqueLanes.length,
  };
}
