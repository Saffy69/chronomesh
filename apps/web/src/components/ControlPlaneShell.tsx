"use client";

import { Code2, Compass } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChaosControlBar } from "@/components/ChaosControlBar";
import { ExecutionCanvas } from "@/components/dag/ExecutionCanvas";
import { InspectorDrawerShell } from "@/components/InspectorDrawerShell";
import { JudgeTourBanner } from "@/components/JudgeTourBanner";
import {
  RunActionButtons,
  RunComparisonStrip,
} from "@/components/RunExecutionControls";
import { RunHistoryDropdown } from "@/components/RunHistoryDropdown";
import { SdkSourceDrawer } from "@/components/SdkSourceDrawer";
import {
  TelemetryHeader,
  type EngineConnectionState,
} from "@/components/TelemetryHeader";
import { useRunStream } from "@/hooks/useRunStream";
import { fetchEngineHealth, getEngineBaseUrl } from "@/lib/api";
import { useRunStore } from "@/store/useRunStore";

const HEALTH_POLL_INTERVAL_MS = 15_000;

export function ControlPlaneShell() {
  const [connection, setConnection] = useState<EngineConnectionState>({
    status: "connecting",
  });
  const [refreshing, setRefreshing] = useState(false);
  const [sdkDrawerOpen, setSdkDrawerOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(true);
  const bootstrappedRef = useRef(false);
  const engineUrl = getEngineBaseUrl();

  const activeRunId = useRunStore((s) => s.activeRunId);
  const activeRunStatus = useRunStore((s) => s.runDetail?.run.status ?? null);
  const bootstrap = useRunStore((s) => s.bootstrap);

  // Maintain live SSE stream + REST hydration fallback for the active run.
  useRunStream(activeRunId, activeRunStatus);

  const checkHealth = useCallback(
    async (signal?: AbortSignal) => {
      setRefreshing(true);
      const startedAt = performance.now();
      try {
        const health = await fetchEngineHealth(signal);
        const latencyMs = Math.max(
          1,
          Math.round(performance.now() - startedAt),
        );
        setConnection({ status: "online", health, latencyMs });
        if (!bootstrappedRef.current) {
          bootstrappedRef.current = true;
          void bootstrap();
        }
      } catch (err) {
        if (signal?.aborted) return;
        const message =
          err instanceof Error ? err.message : "Unknown connection error";
        setConnection({ status: "offline", error: message });
      } finally {
        if (!signal?.aborted) {
          setRefreshing(false);
        }
      }
    },
    [bootstrap],
  );

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);

    const timer = window.setInterval(() => {
      void checkHealth();
    }, HEALTH_POLL_INTERVAL_MS);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [checkHealth]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#090D16]">
      <TelemetryHeader
        connection={connection}
        engineUrl={engineUrl}
        onRefresh={() => void checkHealth()}
        refreshing={refreshing}
        rightActionsSlot={
          <div className="flex items-center gap-1.5">
            <RunHistoryDropdown />
            <button
              type="button"
              onClick={() => setTourOpen((prev) => !prev)}
              aria-pressed={tourOpen}
              title="Toggle the 60-Second Interactive Judge Guided Tour"
              className={`flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                tourOpen
                  ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-200"
                  : "border-[#1E293B] bg-[#090D16] text-slate-300 hover:border-[#334155] hover:bg-[#121A2B]"
              }`}
            >
              <Compass
                className="h-3.5 w-3.5 text-emerald-400"
                aria-hidden="true"
              />
              <span className="hidden md:inline">60s Tour</span>
            </button>
            <button
              type="button"
              onClick={() => setSdkDrawerOpen(true)}
              title="Inspect the real @mesh.node Python SDK source code behind each scenario"
              className="flex items-center gap-1.5 rounded border border-[#1E293B] bg-[#090D16] px-2.5 py-1 font-mono text-[11px] text-slate-300 transition-colors hover:border-emerald-500/40 hover:bg-[#121A2B] hover:text-emerald-200"
            >
              <Code2
                className="h-3.5 w-3.5 text-emerald-400"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">@mesh.node SDK</span>
            </button>
          </div>
        }
      />
      <ChaosControlBar
        actionsSlot={
          <RunActionButtons engineOnline={connection.status === "online"} />
        }
        comparisonSlot={
          <RunComparisonStrip engineOnline={connection.status === "online"} />
        }
      />
      <JudgeTourBanner
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        engineOnline={connection.status === "online"}
      />
      <main className="flex min-h-0 flex-1 overflow-hidden">
        <ExecutionCanvas />
        <InspectorDrawerShell connection={connection} engineUrl={engineUrl} />
      </main>
      <SdkSourceDrawer
        open={sdkDrawerOpen}
        onClose={() => setSdkDrawerOpen(false)}
      />
    </div>
  );
}
