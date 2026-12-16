"use client";

import { useCallback, useEffect, useState } from "react";
import { DagCanvasShell } from "@/components/DagCanvasShell";
import { InspectorDrawerShell } from "@/components/InspectorDrawerShell";
import {
  TelemetryHeader,
  type EngineConnectionState,
} from "@/components/TelemetryHeader";
import { fetchEngineHealth, getEngineBaseUrl } from "@/lib/api";

const HEALTH_POLL_INTERVAL_MS = 15_000;

export function ControlPlaneShell() {
  const [connection, setConnection] = useState<EngineConnectionState>({
    status: "connecting",
  });
  const [refreshing, setRefreshing] = useState(false);
  const engineUrl = getEngineBaseUrl();

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    const startedAt = performance.now();
    try {
      const health = await fetchEngineHealth(signal);
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      setConnection({ status: "online", health, latencyMs });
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
  }, []);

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
      <main className="flex min-h-0 flex-1 overflow-hidden">
        <DagCanvasShell />
        <InspectorDrawerShell connection={connection} engineUrl={engineUrl} />
      </main>
    </div>
  );
}
