import type { z } from "zod";
import {
  HealthResponseSchema,
  type HealthResponse,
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
