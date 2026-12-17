"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChaosControlBar } from "@/components/ChaosControlBar";
import { ExecutionCanvas } from "@/components/dag/ExecutionCanvas";
import { InspectorDrawerShell } from "@/components/InspectorDrawerShell";
import {
  RunActionButtons,
  RunComparisonStrip,
} from "@/components/RunExecutionControls";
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
      />
      <ChaosControlBar
        actionsSlot={
          <RunActionButtons engineOnline={connection.status === "online"} />
        }
        comparisonSlot={
          <RunComparisonStrip engineOnline={connection.status === "online"} />
        }
      />
      <main className="flex min-h-0 flex-1 overflow-hidden">
        <ExecutionCanvas />
        <InspectorDrawerShell connection={connection} engineUrl={engineUrl} />
      </main>
    </div>
  );
}
