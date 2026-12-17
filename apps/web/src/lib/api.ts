import { z } from "zod";
import {
  HealthResponseSchema,
  ManualForkResponseSchema,
  PolicyResponseSchema,
  RegressionExportResponseSchema,
  RunDetailResponseSchema,
  RunSummarySchema,
  ScenarioSourceResponseSchema,
  ScenarioSummarySchema,
  SnapshotDetailResponseSchema,
  type CreateRunRequest,
  type HealthResponse,
  type ManualForkRequest,
  type ManualForkResponse,
  type PolicyResponse,
  type RegressionExportResponse,
  type RunDetailResponse,
  type RunSummary,
  type ScenarioSourceResponse,
  type ScenarioSummary,
  type SnapshotDetailResponse,
} from "@/lib/schemas";

const DEFAULT_ENGINE_URL = "http://localhost:8000";

export function getEngineBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_ENGINE_URL?.trim();
  return (configured && configured.length > 0 ? configured : DEFAULT_ENGINE_URL).replace(
    /\/+$/,
    "",
  );
}

export class EngineApiError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(path: string, status: number, message: string) {
    super(message);
    this.name = "EngineApiError";
    this.status = status;
    this.path = path;
  }
}

export async function requestJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const url = `${getEngineBaseUrl()}${path}`;
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    throw new EngineApiError(
      path,
      response.status,
      bodyText || `Engine responded with HTTP ${response.status}`,
    );
  }

  const raw: unknown = await response.json();
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new EngineApiError(
      path,
      response.status,
      `Contract validation failed for ${path}: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`,
    );
  }

  return parsed.data;
}

export async function fetchEngineHealth(
  signal?: AbortSignal,
): Promise<HealthResponse> {
  return requestJson("/healthz", HealthResponseSchema, { signal });
}

export async function fetchScenarios(
  signal?: AbortSignal,
): Promise<ScenarioSummary[]> {
  return requestJson("/api/v1/scenarios", z.array(ScenarioSummarySchema), {
    signal,
  });
}

export async function fetchScenarioSource(
  scenarioId: string,
  signal?: AbortSignal,
): Promise<ScenarioSourceResponse> {
  return requestJson(
    `/api/v1/scenarios/${encodeURIComponent(scenarioId)}/source`,
    ScenarioSourceResponseSchema,
    { signal },
  );
}

export async function listRuns(
  params?: { scenarioId?: string; limit?: number },
  signal?: AbortSignal,
): Promise<RunSummary[]> {
  const search = new URLSearchParams();
  if (params?.scenarioId) search.set("scenario_id", params.scenarioId);
  if (params?.limit !== undefined) search.set("limit", String(params.limit));
  const query = search.toString();
  return requestJson(
    `/api/v1/runs${query ? `?${query}` : ""}`,
    z.array(RunSummarySchema),
    { signal },
  );
}

export async function createRun(
  body: CreateRunRequest,
  signal?: AbortSignal,
): Promise<RunDetailResponse> {
  return requestJson("/api/v1/runs", RunDetailResponseSchema, {
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
}

export async function fetchRunDetail(
  runId: string,
  signal?: AbortSignal,
): Promise<RunDetailResponse> {
  return requestJson(
    `/api/v1/runs/${encodeURIComponent(runId)}`,
    RunDetailResponseSchema,
    { signal },
  );
}

export async function fetchSnapshotDetail(
  runId: string,
  snapshotId: string,
  signal?: AbortSignal,
): Promise<SnapshotDetailResponse> {
  return requestJson(
    `/api/v1/runs/${encodeURIComponent(runId)}/snapshots/${encodeURIComponent(snapshotId)}`,
    SnapshotDetailResponseSchema,
    { signal },
  );
}

export async function forkRunFromSnapshot(
  runId: string,
  body: ManualForkRequest,
  signal?: AbortSignal,
): Promise<ManualForkResponse> {
  return requestJson(
    `/api/v1/runs/${encodeURIComponent(runId)}/fork`,
    ManualForkResponseSchema,
    {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    },
  );
}

export async function fetchPolicies(
  params?: { scenarioId?: string; enabledOnly?: boolean },
  signal?: AbortSignal,
): Promise<PolicyResponse[]> {
  const search = new URLSearchParams();
  if (params?.scenarioId) search.set("scenario_id", params.scenarioId);
  if (params?.enabledOnly) search.set("enabled_only", "true");
  const query = search.toString();
  return requestJson(
    `/api/v1/policies${query ? `?${query}` : ""}`,
    z.array(PolicyResponseSchema),
    { signal },
  );
}

export async function togglePolicyEnabled(
  policyId: string,
  enabled: boolean,
  signal?: AbortSignal,
): Promise<PolicyResponse> {
  return requestJson(
    `/api/v1/policies/${encodeURIComponent(policyId)}`,
    PolicyResponseSchema,
    {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
      signal,
    },
  );
}

export async function fetchPolicyRegression(
  policyId: string,
  signal?: AbortSignal,
): Promise<RegressionExportResponse> {
  return requestJson(
    `/api/v1/policies/${encodeURIComponent(policyId)}/regression`,
    RegressionExportResponseSchema,
    { signal },
  );
}

export function getRunStreamUrl(runId: string): string {
  return `${getEngineBaseUrl()}/api/v1/runs/${encodeURIComponent(runId)}/stream`;
}
