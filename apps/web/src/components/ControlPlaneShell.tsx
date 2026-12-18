"use client";

import {
  AlertTriangle,
  Code2,
  Compass,
  RefreshCw,
  WifiOff,
  X,
} from "lucide-react";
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
import {
  TelemetryHeader,
  type EngineConnectionState,
} from "@/components/TelemetryHeader";
import { useRunStream } from "@/hooks/useRunStream";
import { fetchEngineHealth, getEngineBaseUrl } from "@/lib/api";
import { useRunStore } from "@/store/useRunStore";

const HEALTH_POLL_INTERVAL_MS = 15_000;

interface ControlPlaneShellProps {
  tourOpen: boolean;
  onSetTourOpen: (next: boolean) => void;
  onOpenSdk: () => void;
}

export function ControlPlaneShell({
  tourOpen,
  onSetTourOpen,
  onOpenSdk,
}: ControlPlaneShellProps) {
  const [connection, setConnection] = useState<EngineConnectionState>({
    status: "connecting",
  });
  const [refreshing, setRefreshing] = useState(false);
  const bootstrappedRef = useRef(false);
  const engineUrl = getEngineBaseUrl();

  const activeRunId = useRunStore((s) => s.activeRunId);
  const activeRunStatus = useRunStore((s) => s.runDetail?.run.status ?? null);
  const storeError = useRunStore((s) => s.error);
  const clearError = useRunStore((s) => s.clearError);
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
    <section
      id="control-plane"
      aria-label="Live ChronoMesh Time-Travel Control Plane"
      className="border-t border-[#e6e7ea] px-[var(--pad)] pt-[clamp(48px,6vw,84px)] pb-[16px]"
    >
      {/* Editorial Section Header matching Sky Tear typography */}
      <div className="mb-[26px] flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <span className="inline-block bg-[#2b8bf2] px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-white">
            Live Control Plane
          </span>
          <h2
            className="st-serif mt-3 text-[#14161c]"
            style={{
              fontSize: "clamp(32px, 3.6vw, 52px)",
              lineHeight: 1.0,
            }}
          >
            Inspect, Fork &amp; Self-Heal Live
          </h2>
        </div>

        <p className="max-w-[32em] text-[15.5px] leading-[1.55] text-[#555963]">
          Inject chaos faults across three real multi-agent workflows, watch
          parallel counterfactual forks race over SSE, and verify zero-retry
          guardrail promotion in real time.
        </p>
      </div>

      {/* Sharp-Cornered Architectural Control Plane Frame */}
      <div className="flex h-[clamp(720px,84vh,920px)] min-h-[640px] flex-col overflow-hidden border border-[#e6e7ea] bg-white shadow-[0_32px_64px_-40px_rgba(20,22,28,0.22)]">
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
                onClick={() => onSetTourOpen(!tourOpen)}
                aria-pressed={tourOpen}
                title="Toggle the 60-Second Interactive Judge Guided Tour"
                className={`flex cursor-pointer items-center gap-1.5 border px-2 py-1 font-mono text-[11px] transition-colors ${
                  tourOpen
                    ? "border-[#2b8bf2] bg-[#2b8bf2] text-white"
                    : "border-[#e6e7ea] bg-white text-[#555963] hover:border-[#cfd1d6] hover:bg-[#f6f7f9] hover:text-[#14161c]"
                }`}
              >
                <Compass
                  className={`h-3.5 w-3.5 ${tourOpen ? "text-white" : "text-[#2b8bf2]"}`}
                  aria-hidden="true"
                />
                <span className="hidden md:inline">60s Tour</span>
              </button>
              <button
                type="button"
                onClick={onOpenSdk}
                title="Inspect the real @mesh.node Python SDK source code behind each scenario"
                className="flex cursor-pointer items-center gap-1.5 border border-[#e6e7ea] bg-white px-2.5 py-1 font-mono text-[11px] text-[#555963] transition-colors hover:border-[#2b8bf2] hover:bg-[#eff6ff] hover:text-[#1d4ed8]"
              >
                <Code2
                  className="h-3.5 w-3.5 text-[#2b8bf2]"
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
          onClose={() => onSetTourOpen(false)}
          engineOnline={connection.status === "online"}
        />

        {connection.status === "offline" && (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#fecaca] bg-[#fef2f2] px-4 py-1.5 font-mono text-[11px] text-[#991b1b]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <WifiOff
                className="h-3.5 w-3.5 shrink-0 text-[#dc2626]"
                aria-hidden="true"
              />
              <span className="truncate">
                Engine unreachable at{" "}
                <span className="font-semibold text-[#7f1d1d]">{engineUrl}</span>{" "}
                — {connection.error}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void checkHealth()}
              disabled={refreshing}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 border border-[#fca5a5] bg-white px-2 py-0.5 text-[10px] font-medium text-[#b91c1c] transition-colors hover:bg-[#fef2f2] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Reconnect
            </button>
          </div>
        )}

        {storeError && connection.status !== "offline" && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-[#fde68a] bg-[#fffbeb] px-4 py-1.5 font-mono text-[11px] text-[#92400e]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle
                className="h-3.5 w-3.5 shrink-0 text-[#d97706]"
                aria-hidden="true"
              />
              <span className="truncate">{storeError}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              aria-label="Dismiss error message"
              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center text-[#b45309] transition-colors hover:bg-[#fef3c7]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          <ExecutionCanvas />
          <InspectorDrawerShell connection={connection} engineUrl={engineUrl} />
        </main>
      </div>
    </section>
  );
}
