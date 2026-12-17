"use client";

import { create } from "zustand";
import {
  createRun,
  fetchPolicies,
  fetchRunDetail,
  fetchScenarios,
  fetchSnapshotDetail,
  forkRunFromSnapshot,
  listRuns,
  togglePolicyEnabled,
} from "@/lib/api";
import type {
  ChaosFaultType,
  CreateRunRequest,
  ManualForkRequest,
  ManualForkResponse,
  PolicyResponse,
  RunDetailResponse,
  RunStatus,
  RunSummary,
  ScenarioSummary,
  SnapshotDetailResponse,
  StreamEvent,
} from "@/lib/schemas";

export type StreamStatus =
  | "idle"
  | "connecting"
  | "live"
  | "reconnecting"
  | "closed"
  | "error";

export type InspectorTab = "state" | "oracle" | "policies";

export interface ActiveNodeHint {
  nodeId: string;
  branchId: string;
  stepIndex: number;
}

const MAX_LIVE_EVENTS = 200;

function pickDefaultSnapshotId(detail: RunDetailResponse): string | null {
  if (detail.nodes.length === 0) return null;
  const promoted = [...detail.nodes]
    .reverse()
    .find((node) => node.status === "promoted");
  if (promoted) return promoted.snapshot_id;

  const tripped = [...detail.nodes]
    .reverse()
    .find((node) => node.status === "breaker_tripped");
  if (tripped) return tripped.snapshot_id;

  return detail.nodes[detail.nodes.length - 1]?.snapshot_id ?? null;
}

function upsertRunSummary(
  runs: RunSummary[],
  summary: RunSummary,
): RunSummary[] {
  const existingIndex = runs.findIndex((r) => r.run_id === summary.run_id);
  if (existingIndex === -1) {
    return [summary, ...runs];
  }
  const next = [...runs];
  next[existingIndex] = summary;
  return next;
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : "Unexpected control-plane error";
}

interface RunStoreState {
  scenarios: ScenarioSummary[];
  selectedScenarioId: string;
  enabledFaults: ChaosFaultType[];
  runs: RunSummary[];
  activeRunId: string | null;
  runDetail: RunDetailResponse | null;
  selectedSnapshotId: string | null;
  selectedSnapshotDetail: SnapshotDetailResponse | null;
  activeInspectorTab: InspectorTab;
  policies: PolicyResponse[];
  streamStatus: StreamStatus;
  liveEvents: StreamEvent[];
  activeNodeHint: ActiveNodeHint | null;
  isLoadingInitial: boolean;
  isHydratingRun: boolean;
  isLoadingSnapshot: boolean;
  isLaunchingRun: boolean;
  isForking: boolean;
  error: string | null;

  bootstrap: () => Promise<void>;
  selectScenario: (scenarioId: string) => void;
  toggleFault: (fault: ChaosFaultType) => void;
  setEnabledFaults: (faults: ChaosFaultType[]) => void;
  selectRun: (runId: string) => Promise<void>;
  hydrateRun: (
    runId: string,
    options?: { silent?: boolean; keepSelection?: boolean },
  ) => Promise<RunDetailResponse | null>;
  launchRun: (request: CreateRunRequest) => Promise<RunDetailResponse | null>;
  selectSnapshot: (snapshotId: string | null) => Promise<void>;
  setActiveInspectorTab: (tab: InspectorTab) => void;
  forkFromSnapshot: (
    request: ManualForkRequest,
  ) => Promise<ManualForkResponse | null>;
  refreshPolicies: (scenarioId?: string) => Promise<void>;
  togglePolicy: (policyId: string, enabled: boolean) => Promise<void>;
  setStreamStatus: (status: StreamStatus) => void;
  ingestStreamEvent: (event: StreamEvent) => void;
  clearError: () => void;
}

let latestSnapshotRequestToken = 0;

export const useRunStore = create<RunStoreState>((set, get) => ({
  scenarios: [],
  selectedScenarioId: "",
  enabledFaults: [],
  runs: [],
  activeRunId: null,
  runDetail: null,
  selectedSnapshotId: null,
  selectedSnapshotDetail: null,
  activeInspectorTab: "state",
  policies: [],
  streamStatus: "idle",
  liveEvents: [],
  activeNodeHint: null,
  isLoadingInitial: false,
  isHydratingRun: false,
  isLoadingSnapshot: false,
  isLaunchingRun: false,
  isForking: false,
  error: null,

  bootstrap: async () => {
    set({ isLoadingInitial: true, error: null });
    try {
      const [scenarios, runs, policies] = await Promise.all([
        fetchScenarios(),
        listRuns({ limit: 40 }),
        fetchPolicies(),
      ]);

      const currentScenarioId = get().selectedScenarioId;
      const nextScenarioId =
        currentScenarioId &&
        scenarios.some((s) => s.scenario_id === currentScenarioId)
          ? currentScenarioId
          : (scenarios[0]?.scenario_id ?? "");

      const matchedScenario = scenarios.find(
        (s) => s.scenario_id === nextScenarioId,
      );
      const nextFaults =
        get().enabledFaults.length > 0
          ? get().enabledFaults
          : [...(matchedScenario?.default_faults ?? [])];

      const existingRunId = get().activeRunId;
      const initialRunId = existingRunId ?? runs[0]?.run_id ?? null;

      set({
        scenarios,
        selectedScenarioId: nextScenarioId,
        enabledFaults: nextFaults,
        runs,
        policies,
        isLoadingInitial: false,
      });

      if (initialRunId) {
        await get().selectRun(initialRunId);
      }
    } catch (err) {
      set({
        isLoadingInitial: false,
        error: formatError(err),
      });
    }
  },

  selectScenario: (scenarioId) => {
    const matched = get().scenarios.find((s) => s.scenario_id === scenarioId);
    set({
      selectedScenarioId: scenarioId,
      enabledFaults: matched ? [...matched.default_faults] : [],
    });
  },

  toggleFault: (fault) => {
    set((state) => {
      const exists = state.enabledFaults.includes(fault);
      return {
        enabledFaults: exists
          ? state.enabledFaults.filter((f) => f !== fault)
          : [...state.enabledFaults, fault],
      };
    });
  },

  setEnabledFaults: (faults) => {
    set({ enabledFaults: [...faults] });
  },

  selectRun: async (runId) => {
    set({
      activeRunId: runId,
      liveEvents: [],
      activeNodeHint: null,
      selectedSnapshotId: null,
      selectedSnapshotDetail: null,
      error: null,
    });
    await get().hydrateRun(runId, { silent: false, keepSelection: false });
  },

  hydrateRun: async (runId, options) => {
    const silent = options?.silent ?? false;
    const keepSelection = options?.keepSelection ?? true;
    if (!silent) {
      set({ isHydratingRun: true, error: null });
    }
    try {
      const detail = await fetchRunDetail(runId);

      // Ignore stale responses if user switched to another run while in flight.
      if (get().activeRunId !== null && get().activeRunId !== runId) {
        return null;
      }

      const prevSelected = keepSelection ? get().selectedSnapshotId : null;
      const selectionStillValid =
        prevSelected !== null &&
        detail.nodes.some((n) => n.snapshot_id === prevSelected);
      const nextSelectedId = selectionStillValid
        ? prevSelected
        : pickDefaultSnapshotId(detail);

      set((state) => ({
        activeRunId: runId,
        runDetail: detail,
        runs: upsertRunSummary(state.runs, detail.run),
        selectedScenarioId: detail.run.scenario_id || state.selectedScenarioId,
        selectedSnapshotId: nextSelectedId,
        isHydratingRun: false,
      }));

      if (
        nextSelectedId !== null &&
        get().selectedSnapshotDetail?.snapshot.snapshot_id !== nextSelectedId
      ) {
        void get().selectSnapshot(nextSelectedId);
      }

      return detail;
    } catch (err) {
      set({
        isHydratingRun: false,
        ...(silent ? {} : { error: formatError(err) }),
      });
      return null;
    }
  },

  launchRun: async (request) => {
    set({
      isLaunchingRun: true,
      error: null,
      liveEvents: [],
      activeNodeHint: null,
      selectedSnapshotId: null,
      selectedSnapshotDetail: null,
    });
    try {
      const detail = await createRun(request);
      const defaultSnap = pickDefaultSnapshotId(detail);

      set((state) => ({
        activeRunId: detail.run.run_id,
        selectedScenarioId: detail.run.scenario_id,
        runDetail: detail,
        runs: upsertRunSummary(state.runs, detail.run),
        selectedSnapshotId: defaultSnap,
        isLaunchingRun: false,
      }));

      if (defaultSnap) {
        void get().selectSnapshot(defaultSnap);
      }
      if (!request.async_mode) {
        void get().refreshPolicies();
      }
      return detail;
    } catch (err) {
      set({
        isLaunchingRun: false,
        error: formatError(err),
      });
      return null;
    }
  },

  selectSnapshot: async (snapshotId) => {
    const runId = get().activeRunId;
    if (snapshotId === null || runId === null) {
      set({ selectedSnapshotId: null, selectedSnapshotDetail: null });
      return;
    }

    const token = ++latestSnapshotRequestToken;
    set({ selectedSnapshotId: snapshotId, isLoadingSnapshot: true });

    try {
      const detail = await fetchSnapshotDetail(runId, snapshotId);
      if (token !== latestSnapshotRequestToken) return;
      set({
        selectedSnapshotDetail: detail,
        isLoadingSnapshot: false,
      });
    } catch (err) {
      if (token !== latestSnapshotRequestToken) return;
      set({
        isLoadingSnapshot: false,
        error: formatError(err),
      });
    }
  },

  setActiveInspectorTab: (tab) => {
    set({ activeInspectorTab: tab });
  },

  forkFromSnapshot: async (request) => {
    const runId = get().activeRunId;
    if (!runId) return null;

    set({ isForking: true, error: null });
    try {
      const response = await forkRunFromSnapshot(runId, request);
      const hydrated = await get().hydrateRun(runId, {
        silent: true,
        keepSelection: true,
      });

      const lastForkSnap =
        response.snapshots[response.snapshots.length - 1]?.snapshot_id ?? null;
      if (lastForkSnap && hydrated) {
        await get().selectSnapshot(lastForkSnap);
      }

      set({ isForking: false });
      return response;
    } catch (err) {
      set({
        isForking: false,
        error: formatError(err),
      });
      return null;
    }
  },

  refreshPolicies: async (scenarioId) => {
    try {
      const policies = await fetchPolicies(
        scenarioId ? { scenarioId } : undefined,
      );
      set({ policies });
    } catch (err) {
      set({ error: formatError(err) });
    }
  },

  togglePolicy: async (policyId, enabled) => {
    try {
      const updated = await togglePolicyEnabled(policyId, enabled);
      set((state) => {
        const policies = state.policies.map((item) =>
          item.policy.policy_id === policyId ? updated : item,
        );
        const runDetail = state.runDetail
          ? {
              ...state.runDetail,
              active_policies: enabled
                ? [
                    ...state.runDetail.active_policies.filter(
                      (p) => p.policy_id !== policyId,
                    ),
                    updated.policy,
                  ]
                : state.runDetail.active_policies.filter(
                    (p) => p.policy_id !== policyId,
                  ),
            }
          : null;
        return { policies, runDetail };
      });
    } catch (err) {
      set({ error: formatError(err) });
    }
  },

  setStreamStatus: (status) => {
    set({ streamStatus: status });
  },

  ingestStreamEvent: (event) => {
    set((state) => {
      if (state.activeRunId !== event.run_id) {
        return state;
      }
      if (state.liveEvents.some((e) => e.event_id === event.event_id)) {
        return state;
      }

      const nextEvents = [...state.liveEvents, event].slice(-MAX_LIVE_EVENTS);

      let nextHint = state.activeNodeHint;
      if (event.event_type === "node.started") {
        const nodeId =
          typeof event.payload.node_id === "string"
            ? event.payload.node_id
            : "node";
        const stepIndex =
          typeof event.payload.step_index === "number"
            ? event.payload.step_index
            : 0;
        nextHint = {
          nodeId,
          branchId: event.branch_id,
          stepIndex,
        };
      } else if (
        event.event_type === "node.checkpointed" ||
        event.event_type === "run.completed" ||
        event.event_type === "run.escalated"
      ) {
        nextHint = null;
      }

      let nextRunDetail = state.runDetail;
      if (nextRunDetail && nextRunDetail.run.run_id === event.run_id) {
        let nextStatus: RunStatus = nextRunDetail.run.status;
        if (event.event_type === "run.started") nextStatus = "running";
        if (event.event_type === "breaker.tripped") nextStatus = "healing";
        if (event.event_type === "run.completed") nextStatus = "completed";
        if (event.event_type === "run.escalated") nextStatus = "escalated";

        if (nextStatus !== nextRunDetail.run.status) {
          nextRunDetail = {
            ...nextRunDetail,
            run: {
              ...nextRunDetail.run,
              status: nextStatus,
            },
          };
        }
      }

      return {
        liveEvents: nextEvents,
        activeNodeHint: nextHint,
        runDetail: nextRunDetail,
      };
    });
  },

  clearError: () => {
    set({ error: null });
  },
}));
