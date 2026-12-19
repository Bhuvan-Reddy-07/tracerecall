export type Severity = "SEV-1" | "SEV-2" | "SEV-3";
export type Confidence = "High" | "Medium" | "Low";

export interface AlertInput {
  alert_id: string;
  service: string;
  severity: Severity;
  error_code: string;
  timestamp: string;
  raw_log: string;
  use_memory: boolean;
}

export interface AlertPreset extends AlertInput {
  title: string;
  act_badge?: string | null;
  summary: string;
}

export interface MemoryEvidence {
  id: string;
  memory_type: string;
  text: string;
  score?: number | null;
}

export interface TriageOutput {
  root_cause_hypothesis: string;
  confidence: Confidence;
  do_not_try: string[];
  recommended_actions: string[];
  affected_dependencies: string[];
  memory_used: boolean;
  hindsight_reflection?: string | null;
  recalled_memories: MemoryEvidence[];
  citations: string[];
  latency_ms: number;
  model_used?: string | null;
}

export interface ResolutionInput {
  incident_id: string;
  service: string;
  error_code: string;
  root_cause: string;
  dead_ends: string[];
  verified_fix: string;
  engineer: string;
}

export interface ResolutionResponse {
  status: string;
  message: string;
}

export interface RunbookResponse {
  service: string;
  runbook_markdown: string;
  citations: string[];
  latency_ms: number;
}

export interface HealthResponse {
  status: string;
  bank_id: string;
  hindsight_base_url: string;
  hindsight_configured: boolean;
  groq_configured: boolean;
  primary_model: string;
  fallback_model: string;
}

export const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

const API_URL_STORAGE_KEY = "tracerecall-api-url";

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(API_URL_STORAGE_KEY)?.trim();
    if (saved) {
      return saved.replace(/\/+$/, "");
    }
  }
  return DEFAULT_API_BASE.replace(/\/+$/, "");
}

export function setApiBaseUrl(url: string): void {
  if (typeof window === "undefined") return;
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === DEFAULT_API_BASE) {
    window.localStorage.removeItem(API_URL_STORAGE_KEY);
  } else {
    window.localStorage.setItem(API_URL_STORAGE_KEY, trimmed);
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { detail?: string };
      if (errBody?.detail) {
        message = errBody.detail;
      }
    } catch {
      // ignore non-JSON error payload
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health");
}

export function fetchAlertPresets(): Promise<AlertPreset[]> {
  return requestJson<AlertPreset[]>("/api/alerts/presets");
}

export function triageAlert(payload: AlertInput): Promise<TriageOutput> {
  return requestJson<TriageOutput>("/api/alerts/triage", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function resolveAlert(
  payload: ResolutionInput
): Promise<ResolutionResponse> {
  return requestJson<ResolutionResponse>("/api/alerts/resolve", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchRunbook(service: string): Promise<RunbookResponse> {
  return requestJson<RunbookResponse>(
    `/api/runbooks/${encodeURIComponent(service)}`
  );
}
