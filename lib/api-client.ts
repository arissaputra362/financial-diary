/*
  Client-side API helper. Browser code never reads server env: every call goes
  through an App Router route handler (AC-F3-9). Errors come back in the shared
  envelope `{ error: { code, message, fieldErrors } }`; a duplicate receipt
  carries extra `job`/`draft` fields.
*/

export type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    fieldErrors?: Record<string, string[]> | null;
    /** T-011 duplicate Quick Add match (own custom row or public official row). */
    existing?: {
      kind: "OFFICIAL" | "CUSTOM";
      id: string;
      name: string;
    };
    /** Duplicate statement import match when actor can view the existing batch wallet. */
    existingBatch?: {
      id: string;
      status: string;
      createdAt: string;
      wallet: {
        id: string;
        name: string;
        scope: "PERSONAL" | "SHARING";
      } | null;
    };
    /** Expired import batch context (`IMPORT_EXPIRED`). */
    batchId?: string;
    status?: string;
  };
};

export type ApiRequestInit = RequestInit & {
  timeoutMs?: number;
};

export type ApiResponse<T> = {
  status: number;
  ok: boolean;
  data: (T & ApiErrorBody) | null;
};

const API_REQUEST_TIMEOUT_MS = 15_000;

export async function apiRequest<T>(url: string, init: ApiRequestInit = {}): Promise<ApiResponse<T>> {
  const { timeoutMs = API_REQUEST_TIMEOUT_MS, signal: callerSignal, ...fetchInit } = init;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abortFromCaller = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", abortFromCaller, { once: true });
  }

  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      ...fetchInit,
      signal: controller.signal,
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { status: response.status, ok: response.ok, data: (data as T & ApiErrorBody) ?? null };
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener("abort", abortFromCaller);
  }
}

export function idempotencyHeaders(): Record<string, string> {
  return { "Idempotency-Key": randomKey() };
}

/** UUID per submit attempt (AC-F3-8); the route only requires an 8+ char key. */
function randomKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}