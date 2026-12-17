"use client";

import { useEffect, useRef } from "react";
import { getRunStreamUrl } from "@/lib/api";
import {
  StreamEventSchema,
  StreamEventTypeSchema,
  type RunStatus,
  type StreamEventType,
} from "@/lib/schemas";
import { useRunStore } from "@/store/useRunStore";

const TERMINAL_RUN_STATUSES: ReadonlySet<RunStatus> = new Set([
  "completed",
  "escalated",
  "failed",
]);

const TERMINAL_EVENT_TYPES: ReadonlySet<StreamEventType> = new Set([
  "run.completed",
  "run.escalated",
]);

const HYDRATE_DEBOUNCE_MS = 120;
const FALLBACK_POLL_MS = 1_500;

/**
 * Subscribe to the typed SSE stream for an active run and keep the Zustand DAG
 * store synchronized with coalesced REST hydration and automatic fallback on
 * reconnect or page refresh.
 */
export function useRunStream(
  runId: string | null,
  runStatus: RunStatus | null,
): void {
  const hydrateRun = useRunStore((s) => s.hydrateRun);
  const refreshPolicies = useRunStore((s) => s.refreshPolicies);
  const setStreamStatus = useRunStore((s) => s.setStreamStatus);
  const ingestStreamEvent = useRunStore((s) => s.ingestStreamEvent);

  const hydrateTimerRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);

  const isTerminal =
    runStatus !== null && TERMINAL_RUN_STATUSES.has(runStatus);

  useEffect(() => {
    const clearTimers = () => {
      if (hydrateTimerRef.current !== null) {
        window.clearTimeout(hydrateTimerRef.current);
        hydrateTimerRef.current = null;
      }
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
    };

    if (!runId) {
      setStreamStatus("idle");
      return;
    }

    // Ensure REST state is hydrated if the browser refreshed mid-run or switched runs.
    const currentDetail = useRunStore.getState().runDetail;
    if (!currentDetail || currentDetail.run.run_id !== runId) {
      void hydrateRun(runId, { silent: false });
    }

    if (isTerminal) {
      setStreamStatus("idle");
      return;
    }

    let closedByClient = false;
    setStreamStatus("connecting");

    const scheduleHydration = (immediate = false) => {
      if (immediate) {
        if (hydrateTimerRef.current !== null) {
          window.clearTimeout(hydrateTimerRef.current);
          hydrateTimerRef.current = null;
        }
        void hydrateRun(runId, { silent: true, keepSelection: true });
        return;
      }

      if (hydrateTimerRef.current !== null) return;
      hydrateTimerRef.current = window.setTimeout(() => {
        hydrateTimerRef.current = null;
        void hydrateRun(runId, { silent: true, keepSelection: true });
      }, HYDRATE_DEBOUNCE_MS);
    };

    const source = new EventSource(getRunStreamUrl(runId));

    source.onopen = () => {
      if (closedByClient) return;
      setStreamStatus("live");
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
    };

    const handleEventFrame = (rawEvent: Event) => {
      if (closedByClient) return;
      if (!(rawEvent instanceof MessageEvent) || typeof rawEvent.data !== "string") {
        return;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawEvent.data);
      } catch {
        return;
      }

      const validated = StreamEventSchema.safeParse(parsedJson);
      if (!validated.success) return;

      const streamEvent = validated.data;
      ingestStreamEvent(streamEvent);

      if (TERMINAL_EVENT_TYPES.has(streamEvent.event_type)) {
        closedByClient = true;
        source.close();
        clearTimers();
        setStreamStatus("closed");
        void hydrateRun(runId, { silent: true, keepSelection: true });
        void refreshPolicies();
        return;
      }

      if (streamEvent.event_type === "policy.patched") {
        void refreshPolicies();
      }

      scheduleHydration(
        streamEvent.event_type === "breaker.tripped" ||
          streamEvent.event_type === "oracle.scored",
      );
    };

    for (const eventType of StreamEventTypeSchema.options) {
      source.addEventListener(eventType, handleEventFrame);
    }

    source.onerror = () => {
      if (closedByClient) return;

      if (source.readyState === EventSource.CLOSED) {
        setStreamStatus("error");
      } else {
        setStreamStatus("reconnecting");
      }

      // Fall back to REST hydration so the DAG stays accurate even across dropped SSE connections.
      if (fallbackTimerRef.current === null) {
        fallbackTimerRef.current = window.setTimeout(() => {
          fallbackTimerRef.current = null;
          void hydrateRun(runId, { silent: true, keepSelection: true });
        }, FALLBACK_POLL_MS);
      }
    };

    return () => {
      closedByClient = true;
      clearTimers();
      for (const eventType of StreamEventTypeSchema.options) {
        source.removeEventListener(eventType, handleEventFrame);
      }
      source.close();
    };
  }, [
    runId,
    isTerminal,
    hydrateRun,
    refreshPolicies,
    setStreamStatus,
    ingestStreamEvent,
  ]);
}
