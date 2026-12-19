"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  FileText,
  History,
  Keyboard,
  Layers,
  Loader2,
  Menu,
  Moon,
  Plus,
  Radio,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import {
  AlertInput,
  AlertPreset,
  DEFAULT_API_BASE,
  fetchAlertPresets,
  fetchHealth,
  fetchRunbook,
  getApiBaseUrl,
  HealthResponse,
  MemoryEvidence,
  resolveAlert,
  RunbookResponse,
  setApiBaseUrl,
  Severity,
  triageAlert,
  TriageOutput,
} from "@/lib/api";
import { HistoryTab, TriageHistoryEntry } from "@/components/HistoryTab";
import {
  SettingsModal,
  ShortcutsModal,
  SiteFooter,
  ToastMessage,
  ToastViewport,
} from "@/components/WarRoomOverlays";

const FALLBACK_PRESETS: AlertPreset[] = [
  {
    alert_id: "ALT-2026-001",
    title: "Checkout 504 Outage",
    act_badge: "Act 1",
    summary:
      "Checkout API timing out acquiring session lock on prod-redis-01 right after midnight UTC.",
    service: "checkout-api",
    severity: "SEV-1",
    error_code: "HTTP_504_REDIS_POOL_EXHAUSTED",
    timestamp: "2026-12-18T00:07:14Z",
    raw_log:
      "[00:07:14 UTC] ERROR checkout-api/sessionStore: Upstream timeout acquiring session lock on prod-redis-01 (10.24.8.12:6379); active clients 500/500 (maxclients reached); HTTP 504 Gateway Timeout on POST /v2/checkout/confirm (p99=15012ms)",
    use_memory: true,
  },
  {
    alert_id: "ALT-2026-002",
    title: "Payment Webhook Lock Timeout",
    act_badge: "Act 3",
    summary:
      "Stripe payment webhooks stalling on shared Redis idempotency lock acquisition.",
    service: "payment-webhook",
    severity: "SEV-1",
    error_code: "IDEMPOTENCY_LOCK_TIMEOUT",
    timestamp: "2026-12-18T00:05:42Z",
    raw_log:
      "[00:05:42 UTC] CRITICAL payment-webhook/stripe_handler: Stripe webhook processing P99 latency > 14,200ms; IdempotencyLockTimeout waiting for SETNX on prod-redis-01; queue depth=1,840 events",
    use_memory: true,
  },
];

const RUNBOOK_SERVICES = [
  "checkout-api",
  "payment-webhook",
  "billing-worker",
  "auth-gateway",
];

const HISTORY_STORAGE_KEY = "tracerecall-history";
const RESOLVED_STORAGE_KEY = "tracerecall-resolved-alerts";
const THEME_STORAGE_KEY = "tracerecall-theme";

function subscribeNothing() {
  return () => {};
}

function useThemeStore(): ["light" | "dark", (next: "light" | "dark") => void] {
  const subscribe = useCallback((onStoreChange: () => void) => {
    window.addEventListener("tracerecall-theme-change", onStoreChange);
    window.addEventListener("storage", onStoreChange);
    return () => {
      window.removeEventListener("tracerecall-theme-change", onStoreChange);
      window.removeEventListener("storage", onStoreChange);
    };
  }, []);

  const theme = useSyncExternalStore<"light" | "dark">(
    subscribe,
    () =>
      document.documentElement.getAttribute("data-theme") === "dark"
        ? "dark"
        : "light",
    () => "light"
  );

  const setTheme = useCallback((next: "light" | "dark") => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage failure
    }
    window.dispatchEvent(new Event("tracerecall-theme-change"));
  }, []);

  return [theme, setTheme];
}

function readStoredJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function severityBadgeClass(severity: Severity): string {
  if (severity === "SEV-1") {
    return "bg-[var(--hazard)] text-[var(--hazard-ink)] border-[var(--ink)]";
  }
  if (severity === "SEV-2") {
    return "bg-[var(--ink)] text-[var(--paper)] border-[var(--ink)]";
  }
  return "bg-[var(--paper-recessed)] text-[var(--ink)] border-[var(--ink)]";
}

function confidenceBadgeClass(confidence: string): string {
  if (confidence === "High") {
    return "bg-[var(--ink)] text-[var(--paper)] border-[var(--ink)]";
  }
  if (confidence === "Low") {
    return "bg-[var(--hazard)] text-[var(--hazard-ink)] border-[var(--ink)]";
  }
  return "bg-[var(--paper-recessed)] text-[var(--ink)] border-[var(--ink)]";
}

function memoryTypeMeta(memoryType: string): {
  label: string;
  badgeClass: string;
} {
  const normalized = memoryType.toLowerCase();
  if (normalized === "world_fact" || normalized === "world") {
    return {
      label: "WORLD FACT",
      badgeClass: "bg-[var(--ink)] text-[var(--paper)] border-[var(--ink)]",
    };
  }
  if (normalized === "experience") {
    return {
      label: "EXPERIENCE",
      badgeClass:
        "bg-[var(--hazard)] text-[var(--hazard-ink)] border-[var(--ink)]",
    };
  }
  if (normalized === "observation") {
    return {
      label: "OBSERVATION",
      badgeClass:
        "bg-[var(--paper-recessed)] text-[var(--ink)] border-[var(--ink)]",
    };
  }
  return {
    label: "MEMORY",
    badgeClass: "bg-[var(--paper)] text-[var(--ink)] border-[var(--ink)]",
  };
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function buildTriageMarkdown(alert: AlertPreset, output: TriageOutput): string {
  const deps =
    output.affected_dependencies.length > 0
      ? output.affected_dependencies.join(", ")
      : "None identified";
  const deadEnds =
    output.do_not_try.length > 0
      ? output.do_not_try.map((d) => `- ${d}`).join("\n")
      : "- None recorded";
  const actions =
    output.recommended_actions.length > 0
      ? output.recommended_actions.map((a, i) => `${i + 1}. ${a}`).join("\n")
      : "1. No actions generated";
  const citations =
    output.citations.length > 0
      ? output.citations.map((c) => `- ${c}`).join("\n")
      : "- None";

  return `# TraceRecall Incident Triage Report

- **Alert ID:** ${alert.alert_id}
- **Service:** ${alert.service}
- **Severity:** ${alert.severity}
- **Error Code:** ${alert.error_code}
- **Timestamp:** ${alert.timestamp}
- **Mode:** ${output.memory_used ? "Hindsight Memory ON (TEMPR + Reflect)" : "Stateless Mode (Memory OFF)"}
- **Confidence:** ${output.confidence}
- **Latency:** ${output.latency_ms} ms
- **Model Used:** ${output.model_used ?? "N/A"}

## Raw Log
\`\`\`
${alert.raw_log}
\`\`\`

## Root Cause Hypothesis
${output.root_cause_hypothesis}

**Affected Dependencies:** ${deps}

## Skip These Dead Ends
${deadEnds}

## Recommended Mitigation Steps
${actions}

## Hindsight Reflection Synthesis
${output.hindsight_reflection ?? "N/A (Stateless mode)"}

## Evidence Citations
${citations}
`;
}

export default function WarRoomPage() {
  const isClient = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false
  );
  const [theme, setTheme] = useThemeStore();

  const [activeTab, setActiveTab] = useState<"triage" | "runbooks" | "history">(
    "triage"
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  const [useMemory, setUseMemory] = useState<boolean>(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [apiUrl, setApiUrl] = useState<string>(DEFAULT_API_BASE);

  const [presets, setPresets] = useState<AlertPreset[]>(FALLBACK_PRESETS);
  const [selectedAlert, setSelectedAlert] =
    useState<AlertPreset>(FALLBACK_PRESETS[0]);

  // Search & Severity filter for Alerts Feed
  const [alertSearch, setAlertSearch] = useState<string>("");
  const [severityFilter, setSeverityFilter] = useState<"ALL" | Severity>("ALL");
  const [resolvedAlertIds, setResolvedAlertIds] = useState<string[]>([]);

  const [customDrawerOpen, setCustomDrawerOpen] = useState<boolean>(false);
  const [customService, setCustomService] = useState<string>("checkout-api");
  const [customSeverity, setCustomSeverity] = useState<Severity>("SEV-1");
  const [customErrorCode, setCustomErrorCode] = useState<string>(
    "CUSTOM_TIMEOUT_ERROR"
  );
  const [customRawLog, setCustomRawLog] = useState<string>("");

  const [triaging, setTriaging] = useState<boolean>(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageResult, setTriageResult] = useState<TriageOutput | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copiedRawLog, setCopiedRawLog] = useState<boolean>(false);

  // Verify & Teach Agent form state
  const [incidentId, setIncidentId] = useState<string>("INC-2026-001");
  const [rootCause, setRootCause] = useState<string>("");
  const [deadEndsText, setDeadEndsText] = useState<string>("");
  const [verifiedFix, setVerifiedFix] = useState<string>("");
  const [engineer, setEngineer] = useState<string>("On-Call SRE");
  const [resolving, setResolving] = useState<boolean>(false);
  const [resolveSuccess, setResolveSuccess] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Living Runbooks tab state
  const [selectedRunbookService, setSelectedRunbookService] =
    useState<string>("checkout-api");
  const [customRunbookService, setCustomRunbookService] = useState<string>("");
  const [runbookLoading, setRunbookLoading] = useState<boolean>(false);
  const [runbookError, setRunbookError] = useState<string | null>(null);
  const [runbookData, setRunbookData] = useState<RunbookResponse | null>(null);

  // Session Triage History & Toast Notifications
  const [history, setHistory] = useState<TriageHistoryEntry[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback(
    (tone: ToastMessage["tone"], text: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshBackendData = useCallback(() => {
    fetchHealth()
      .then((h) => {
        setHealth(h);
        setHealthError(null);
      })
      .catch((err: Error) => {
        setHealth(null);
        setHealthError(err.message);
      });

    fetchAlertPresets()
      .then((data) => {
        if (data.length > 0) {
          setPresets(data);
          setSelectedAlert((prev) =>
            data.find((d) => d.alert_id === prev.alert_id) ?? data[0]
          );
        }
      })
      .catch(() => {
        // Keep fallback presets if backend is starting up
      });
  }, []);

  useEffect(() => {
    let active = true;
    // Hydrate persisted client-side preferences/history asynchronously
    Promise.resolve().then(() => {
      if (!active) return;
      setApiUrl(getApiBaseUrl());
      setHistory(readStoredJson<TriageHistoryEntry[]>(HISTORY_STORAGE_KEY, []));
      setResolvedAlertIds(readStoredJson<string[]>(RESOLVED_STORAGE_KEY, []));
    });

    fetchHealth()
      .then((h) => {
        if (active) {
          setHealth(h);
          setHealthError(null);
        }
      })
      .catch((err: Error) => {
        if (active) {
          setHealthError(err.message);
        }
      });

    fetchAlertPresets()
      .then((data) => {
        if (active && data.length > 0) {
          setPresets(data);
          setSelectedAlert(data[0]);
        }
      })
      .catch(() => {
        // Keep fallback presets if backend is offline
      });

    return () => {
      active = false;
    };
  }, []);

  const filteredPresets = useMemo(() => {
    const q = alertSearch.trim().toLowerCase();
    return presets.filter((preset) => {
      if (severityFilter !== "ALL" && preset.severity !== severityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        preset.service.toLowerCase().includes(q) ||
        preset.error_code.toLowerCase().includes(q) ||
        preset.title.toLowerCase().includes(q) ||
        preset.raw_log.toLowerCase().includes(q)
      );
    });
  }, [presets, alertSearch, severityFilter]);

  const act1Preset = useMemo(
    () =>
      presets.find((p) => p.act_badge === "Act 1") ??
      presets[0] ??
      FALLBACK_PRESETS[0],
    [presets]
  );

  const act3Preset = useMemo(
    () =>
      presets.find((p) => p.act_badge === "Act 3") ??
      presets[1] ??
      FALLBACK_PRESETS[1],
    [presets]
  );

  function selectPreset(preset: AlertPreset) {
    setSelectedAlert(preset);
    setTriageError(null);
    setResolveSuccess(null);
    setResolveError(null);
  }

  function applyCustomAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!customRawLog.trim()) return;
    const custom: AlertPreset = {
      alert_id: `ALT-CUSTOM-${Date.now().toString().slice(-4)}`,
      title: `Custom: ${customService}`,
      act_badge: "Custom",
      summary: customRawLog.trim().slice(0, 90),
      service: customService.trim() || "checkout-api",
      severity: customSeverity,
      error_code: customErrorCode.trim() || "UNKNOWN_ERROR",
      timestamp: new Date().toISOString(),
      raw_log: customRawLog.trim(),
      use_memory: useMemory,
    };
    setPresets((prev) => [custom, ...prev]);
    setSelectedAlert(custom);
    setCustomDrawerOpen(false);
    setTriageError(null);
    pushToast("info", `Loaded custom alert for ${custom.service}`);
  }

  const handleAnalyzeIncident = useCallback(
    async (overrideAlert?: AlertPreset) => {
      const target = overrideAlert ?? selectedAlert;
      setTriaging(true);
      setTriageError(null);
      setResolveSuccess(null);

      const payload: AlertInput = {
        alert_id: target.alert_id,
        service: target.service,
        severity: target.severity,
        error_code: target.error_code,
        timestamp: target.timestamp,
        raw_log: target.raw_log,
        use_memory: useMemory,
      };

      try {
        const output = await triageAlert(payload);
        setTriageResult(output);

        const entry: TriageHistoryEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toISOString(),
          alert: target,
          output,
        };
        setHistory((prev) => {
          const next = [entry, ...prev].slice(0, 30);
          try {
            window.localStorage.setItem(
              HISTORY_STORAGE_KEY,
              JSON.stringify(next)
            );
          } catch {
            // ignore storage quota errors
          }
          return next;
        });

        pushToast(
          "ok",
          `Triage complete (${output.confidence} confidence, ${output.latency_ms}ms)`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to triage alert";
        setTriageError(msg);
        pushToast("err", msg);
      } finally {
        setTriaging(false);
      }
    },
    [selectedAlert, useMemory, pushToast]
  );

  // Global Keyboard Shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (e.key === "Escape") {
        setShortcutsOpen(false);
        setSettingsOpen(false);
        setCustomDrawerOpen(false);
        setMobileMenuOpen(false);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        if (activeTab === "triage" && !triaging) {
          e.preventDefault();
          handleAnalyzeIncident();
        }
        return;
      }

      if (isEditable || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setUseMemory((prev) => {
          const next = !prev;
          pushToast("info", `Hindsight Memory switched ${next ? "ON" : "OFF"}`);
          return next;
        });
      } else if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        const next = theme === "light" ? "dark" : "light";
        setTheme(next);
        pushToast("info", `Theme switched to ${next.toUpperCase()}`);
      } else if (e.key === "1") {
        setActiveTab("triage");
      } else if (e.key === "2") {
        setActiveTab("runbooks");
      } else if (e.key === "3") {
        setActiveTab("history");
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, triaging, handleAnalyzeIncident, theme, setTheme, pushToast]);

  function handlePrefillAct2() {
    setIncidentId("INC-2026-001");
    setRootCause(
      "Nightly billing-worker cron (v2.14.3) exhausted prod-redis-01 maxclients=500 due to BILLING_BATCH_SIZE=400."
    );
    setDeadEndsText(
      [
        "Restarting checkout-api pods wasted 12 minutes and did not restore traffic",
        "Scaling checkout-api replicas worsened Redis connection pressure",
      ].join("\n")
    );
    setVerifiedFix(
      "Pause billing-worker cron, run 'redis-cli -h prod-redis-01 CLIENT KILL TYPE normal', and rollback BILLING_BATCH_SIZE=50."
    );
    setEngineer("On-Call SRE");
    setResolveSuccess(null);
    setResolveError(null);
    pushToast("info", "Pre-filled Act 2 verified resolution form");
  }

  async function handleResolveSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rootCause.trim() || !verifiedFix.trim()) {
      setResolveError("ROOT CAUSE AND VERIFIED FIX ARE REQUIRED.");
      return;
    }

    setResolving(true);
    setResolveError(null);
    setResolveSuccess(null);

    const deadEnds = deadEndsText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    try {
      const res = await resolveAlert({
        incident_id: incidentId.trim() || "INC-2026-001",
        service: selectedAlert.service,
        error_code: selectedAlert.error_code,
        root_cause: rootCause.trim(),
        dead_ends: deadEnds,
        verified_fix: verifiedFix.trim(),
        engineer: engineer.trim() || "On-Call SRE",
      });
      setResolveSuccess(res.message);
      setResolvedAlertIds((prev) => {
        const next = prev.includes(selectedAlert.alert_id)
          ? prev
          : [...prev, selectedAlert.alert_id];
        try {
          window.localStorage.setItem(
            RESOLVED_STORAGE_KEY,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      });
      pushToast("ok", res.message);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to commit resolution";
      setResolveError(msg);
      pushToast("err", msg);
    } finally {
      setResolving(false);
    }
  }

  async function handleLoadRunbook(serviceName: string) {
    const clean = serviceName.trim();
    if (!clean) return;
    setSelectedRunbookService(clean);
    setRunbookLoading(true);
    setRunbookError(null);
    try {
      const res = await fetchRunbook(clean);
      setRunbookData(res);
      pushToast("ok", `Synthesized living runbook for ${clean}`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to synthesize runbook";
      setRunbookError(msg);
      pushToast("err", msg);
    } finally {
      setRunbookLoading(false);
    }
  }

  function handleCopyCommand(cmd: string, idx: number) {
    navigator.clipboard?.writeText(cmd);
    setCopiedIndex(idx);
    pushToast("ok", "Copied mitigation step to clipboard");
    setTimeout(() => setCopiedIndex(null), 1500);
  }

  function handleCopyRawLog() {
    navigator.clipboard?.writeText(selectedAlert.raw_log);
    setCopiedRawLog(true);
    pushToast("ok", "Copied raw telemetry log");
    setTimeout(() => setCopiedRawLog(false), 1500);
  }

  function handleExportMarkdown(alert: AlertPreset, output: TriageOutput) {
    const md = buildTriageMarkdown(alert, output);
    triggerDownload(
      `tracerecall-${alert.service}-${alert.alert_id}.md`,
      md,
      "text/markdown;charset=utf-8"
    );
    pushToast("ok", "Downloaded Markdown triage report");
  }

  function handleExportJson(alert: AlertPreset, output: TriageOutput) {
    triggerDownload(
      `tracerecall-${alert.service}-${alert.alert_id}.json`,
      JSON.stringify({ alert, output }, null, 2),
      "application/json;charset=utf-8"
    );
    pushToast("ok", "Downloaded JSON triage payload");
  }

  function handleClearHistory() {
    setHistory([]);
    try {
      window.localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
    pushToast("info", "Cleared session triage history");
  }

  function handleResetSession() {
    setHistory([]);
    setResolvedAlertIds([]);
    try {
      window.localStorage.removeItem(HISTORY_STORAGE_KEY);
      window.localStorage.removeItem(RESOLVED_STORAGE_KEY);
    } catch {
      // ignore
    }
    pushToast("info", "Reset local session history and resolved alert tags");
  }

  const groupedMemories = useMemo(() => {
    const groups: Record<string, MemoryEvidence[]> = {
      world_fact: [],
      experience: [],
      observation: [],
      unknown: [],
    };
    for (const mem of triageResult?.recalled_memories ?? []) {
      const key = mem.memory_type in groups ? mem.memory_type : "unknown";
      groups[key].push(mem);
    }
    return groups;
  }, [triageResult]);

  const keysReady = Boolean(
    health?.hindsight_configured && health?.groq_configured
  );

  return (
    <div className="paper-grain min-h-screen flex flex-col bg-[var(--paper)] text-[var(--ink)]">
      {/* Accessible Skip-to-Content Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 border-2 border-[var(--ink)] bg-[var(--hazard)] text-[var(--hazard-ink)] px-3 py-1.5 font-mono text-xs font-bold uppercase"
      >
        SKIP TO MAIN CONTENT
      </a>

      {/* Industrial Micro-Telemetry Strip */}
      <div className="border-b border-[var(--ink)] bg-[var(--paper-recessed)] px-4 py-1.5 font-mono text-[11px] tracking-[0.08em] uppercase">
        <div className="max-w-[1640px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span>+ SYS {"//"} INCIDENT RESPONSE ENGINE</span>
            <span className="hidden sm:inline text-[var(--ink-muted)]">
              {"///"}
            </span>
            <span className="hidden sm:inline">
              BANK:{" "}
              <data value={health?.bank_id ?? "prod-sre-bank"}>
                {health?.bank_id ?? "prod-sre-bank"}
              </data>
            </span>
          </div>
          <div className="flex items-center gap-2">
            {healthError ? (
              <span className="inline-flex items-center gap-1.5 bg-[var(--hazard)] text-[var(--hazard-ink)] px-2 py-0.5 font-semibold">
                <Radio className="h-3 w-3" />
                BACKEND OFFLINE {"//"} PORT 8000
              </span>
            ) : keysReady ? (
              <span className="inline-flex items-center gap-1.5 bg-[var(--ink)] text-[var(--paper)] px-2 py-0.5 font-semibold">
                <Radio className="h-3 w-3 text-[var(--hazard)]" />
                HINDSIGHT CLOUD CONNECTED {"//"}{" "}
                {health?.bank_id ?? "prod-sre-bank"}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 border border-[var(--ink)] bg-[var(--paper)] text-[var(--hazard)] px-2 py-0.5 font-semibold">
                <AlertTriangle className="h-3 w-3" />
                KEYS REQUIRED IN BACKEND/.ENV
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Swiss Industrial Masthead */}
      <header className="sticky top-0 z-20 bg-[var(--paper)] border-b-2 border-[var(--ink)] px-4 py-3">
        <div className="max-w-[1640px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-3 min-w-0">
            <h1 className="font-display text-[clamp(1.6rem,2.8vw,2.6rem)] leading-[0.88] tracking-[-0.04em] uppercase">
              TRACERECALL
            </h1>
            <span className="hidden md:inline-block font-mono text-[11px] uppercase tracking-[0.1em] border border-[var(--ink)] px-2 py-0.5 bg-[var(--paper-recessed)]">
              [ CO-PILOT {"//"} SPEC 04 ]
            </span>
          </div>

          {/* Desktop Controls */}
          <div className="hidden xl:flex items-center gap-2.5">
            <nav
              aria-label="Primary Workspace"
              className="grid grid-cols-3 gap-[1px] bg-[var(--ink)] border border-[var(--ink)]"
            >
              <button
                type="button"
                onClick={() => setActiveTab("triage")}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 font-mono text-xs uppercase tracking-[0.06em] font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)] ${
                  activeTab === "triage"
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-recessed)]"
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                01 {"//"} War Room
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("runbooks")}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 font-mono text-xs uppercase tracking-[0.06em] font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)] ${
                  activeTab === "runbooks"
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-recessed)]"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                02 {"//"} Runbooks
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 font-mono text-xs uppercase tracking-[0.06em] font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)] ${
                  activeTab === "history"
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-recessed)]"
                }`}
              >
                <History className="h-3.5 w-3.5" />
                03 {"//"} History ({history.length})
              </button>
            </nav>

            {/* Memory ON / OFF Switch */}
            <button
              type="button"
              onClick={() => {
                setUseMemory((prev) => {
                  const next = !prev;
                  pushToast(
                    "info",
                    `Hindsight Memory switched ${next ? "ON" : "OFF"}`
                  );
                  return next;
                });
              }}
              aria-pressed={useMemory}
              className={`inline-flex items-center gap-2 border-2 border-[var(--ink)] px-3.5 py-2 font-mono text-xs uppercase tracking-[0.06em] font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)] ${
                useMemory
                  ? "bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] hover:text-[var(--hazard-ink)]"
                  : "bg-[var(--paper-recessed)] text-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]"
              }`}
            >
              <span
                className={`inline-block h-2.5 w-2.5 border border-current ${
                  useMemory ? "bg-[var(--hazard)]" : "bg-transparent"
                }`}
              />
              <span>
                MEMORY: {useMemory ? "ON [TEMPR]" : "OFF [STATELESS]"}
              </span>
            </button>

            {/* Light / Dark Theme Switcher */}
            <button
              type="button"
              onClick={() => {
                const next = theme === "light" ? "dark" : "light";
                setTheme(next);
                pushToast("info", `Switched to ${next.toUpperCase()} theme`);
              }}
              aria-label="Toggle Light or Dark theme"
              title="Toggle Light / Dark theme (Shortcut: T)"
              className="inline-flex items-center gap-1.5 border-2 border-[var(--ink)] bg-[var(--paper-recessed)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-3 py-2 font-mono text-xs font-bold uppercase transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)]"
            >
              {isClient && theme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-[var(--hazard)]" />
                  LIGHT
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  DARK
                </>
              )}
            </button>

            {/* Shortcuts & Settings Buttons */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="border-2 border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] p-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)]"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="System settings"
              title="System configuration"
              className="border-2 border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] p-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)]"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>

          {/* Mobile / Tablet Compact Controls */}
          <div className="flex xl:hidden items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = theme === "light" ? "dark" : "light";
                setTheme(next);
              }}
              aria-label="Toggle theme"
              className="border-2 border-[var(--ink)] bg-[var(--paper-recessed)] p-2 cursor-pointer"
            >
              {isClient && theme === "dark" ? (
                <Sun className="h-4 w-4 text-[var(--hazard)]" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
              className="border-2 border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] px-3 py-2 font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
              MENU
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Collapsible Menu Drawer */}
        {mobileMenuOpen && (
          <div className="xl:hidden mt-3 pt-3 border-t border-[var(--ink)] space-y-2.5">
            <div className="grid grid-cols-3 gap-[1px] bg-[var(--ink)] border border-[var(--ink)]">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("triage");
                  setMobileMenuOpen(false);
                }}
                className={`py-2 font-mono text-[11px] font-bold uppercase ${
                  activeTab === "triage"
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "bg-[var(--paper)] text-[var(--ink)]"
                }`}
              >
                01 WAR ROOM
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("runbooks");
                  setMobileMenuOpen(false);
                }}
                className={`py-2 font-mono text-[11px] font-bold uppercase ${
                  activeTab === "runbooks"
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "bg-[var(--paper)] text-[var(--ink)]"
                }`}
              >
                02 RUNBOOKS
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("history");
                  setMobileMenuOpen(false);
                }}
                className={`py-2 font-mono text-[11px] font-bold uppercase ${
                  activeTab === "history"
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "bg-[var(--paper)] text-[var(--ink)]"
                }`}
              >
                03 HISTORY ({history.length})
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setUseMemory((prev) => !prev)}
                className={`flex-1 border-2 border-[var(--ink)] px-3 py-2 font-mono text-xs font-bold uppercase ${
                  useMemory
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "bg-[var(--paper-recessed)] text-[var(--ink)]"
                }`}
              >
                MEMORY: {useMemory ? "ON [TEMPR]" : "OFF [STATELESS]"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShortcutsOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="border-2 border-[var(--ink)] bg-[var(--paper)] px-3 py-2 font-mono text-xs font-bold uppercase"
              >
                SHORTCUTS
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="border-2 border-[var(--ink)] bg-[var(--paper)] px-3 py-2 font-mono text-xs font-bold uppercase"
              >
                CONFIG
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      {activeTab === "triage" ? (
        <main
          id="main-content"
          className="flex-1 max-w-[1640px] w-full mx-auto p-3 lg:p-4"
        >
          {/* 1px Deterministic Grid Container */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-[1px] bg-[var(--ink)] border-2 border-[var(--ink)]">
            {/* LEFT PANE (25% -> 3 cols): Incoming Alerts & Demo Triggers */}
            <section className="lg:col-span-3 bg-[var(--paper)] flex flex-col">
              <div className="px-3.5 py-2.5 border-b border-[var(--ink)] bg-[var(--paper-recessed)] flex items-center justify-between">
                <h2 className="font-mono text-xs font-bold uppercase tracking-[0.08em] flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-[var(--hazard)]" />
                  [ 01 {"//"} ALERTS FEED ]
                </h2>
                <data
                  value={filteredPresets.length}
                  className="font-mono text-[11px] uppercase tracking-[0.06em]"
                >
                  {filteredPresets.length}/{presets.length}
                </data>
              </div>

              {/* Search & Severity Filter Controls */}
              <div className="p-2.5 border-b border-[var(--ink)] bg-[var(--paper-recessed)] space-y-2">
                <div className="relative flex items-center">
                  <Search className="h-3.5 w-3.5 absolute left-2.5 text-[var(--ink-muted)] pointer-events-none" />
                  <input
                    type="text"
                    value={alertSearch}
                    onChange={(e) => setAlertSearch(e.target.value)}
                    placeholder="FILTER ALERTS..."
                    aria-label="Filter alerts by service or error code"
                    className="w-full border border-[var(--ink)] bg-[var(--paper)] pl-8 pr-7 py-1.5 font-mono text-[11px] uppercase focus:outline-2 focus:outline-[var(--hazard)]"
                  />
                  {alertSearch && (
                    <button
                      type="button"
                      onClick={() => setAlertSearch("")}
                      aria-label="Clear alert filter"
                      className="absolute right-2 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-[1px] bg-[var(--ink)] border border-[var(--ink)]">
                  {(["ALL", "SEV-1", "SEV-2", "SEV-3"] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter(sev)}
                      className={`py-1 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                        severityFilter === sev
                          ? "bg-[var(--ink)] text-[var(--paper)]"
                          : "bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-recessed)]"
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>

              {/* Demo Scenario Quick Triggers */}
              <div className="p-3 border-b border-[var(--ink)] bg-[var(--paper)] space-y-2">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--ink-muted)]">
                  &gt;&gt;&gt; DEMO SEQUENCE TRIGGERS
                </p>

                <button
                  type="button"
                  onClick={() => selectPreset(act1Preset)}
                  className="w-full text-left border-2 border-[var(--hazard)] bg-[var(--paper)] hover:bg-[var(--hazard)] hover:text-[var(--hazard-ink)] p-2.5 transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-[var(--ink)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold uppercase tracking-[0.04em]">
                      ACT 1: CHECKOUT 504 OUTAGE
                    </span>
                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 bg-[var(--hazard)] text-[var(--hazard-ink)] group-hover:bg-[var(--ink)] group-hover:text-[var(--paper)]">
                      SEV-1
                    </span>
                  </div>
                  <p className="font-mono text-[11px] mt-1 opacity-80 truncate">
                    {act1Preset.error_code}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => selectPreset(act3Preset)}
                  className="w-full text-left border-2 border-[var(--ink)] bg-[var(--paper-recessed)] hover:bg-[var(--ink)] hover:text-[var(--paper)] p-2.5 transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-[var(--hazard)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold uppercase tracking-[0.04em]">
                      ACT 3: WEBHOOK LOCK TIMEOUT
                    </span>
                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 bg-[var(--ink)] text-[var(--paper)] group-hover:bg-[var(--hazard)] group-hover:text-[var(--hazard-ink)]">
                      TRANSFER
                    </span>
                  </div>
                  <p className="font-mono text-[11px] mt-1 opacity-80 truncate">
                    {act3Preset.error_code}
                  </p>
                </button>
              </div>

              {/* Preset Queue */}
              <div className="divide-y divide-[var(--ink)]">
                {filteredPresets.length === 0 ? (
                  <div className="p-4 text-center font-mono text-xs text-[var(--ink-muted)]">
                    NO ALERTS MATCH CURRENT FILTER.
                  </div>
                ) : (
                  filteredPresets.map((preset) => {
                    const isSelected =
                      selectedAlert.alert_id === preset.alert_id;
                    const isResolved = resolvedAlertIds.includes(
                      preset.alert_id
                    );
                    return (
                      <button
                        key={preset.alert_id}
                        type="button"
                        onClick={() => selectPreset(preset)}
                        className={`w-full text-left p-3.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)] ${
                          isSelected
                            ? "bg-[var(--ink)] text-[var(--paper)]"
                            : "bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-recessed)]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold uppercase tracking-[0.05em]">
                            {preset.service}
                          </span>
                          <div className="flex items-center gap-1">
                            {isResolved && (
                              <span className="font-mono text-[9px] font-bold uppercase px-1 py-0.5 border border-current">
                                LEARNED
                              </span>
                            )}
                            {preset.act_badge && (
                              <span
                                className={`font-mono text-[10px] uppercase px-1.5 py-0.5 border ${
                                  isSelected
                                    ? "border-[var(--paper)] text-[var(--paper)]"
                                    : "border-[var(--ink)] bg-[var(--paper-recessed)] text-[var(--ink)]"
                                }`}
                              >
                                {preset.act_badge}
                              </span>
                            )}
                            <span
                              className={`font-mono text-[10px] font-bold px-1.5 py-0.5 border ${severityBadgeClass(
                                preset.severity
                              )}`}
                            >
                              {preset.severity}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs font-semibold uppercase tracking-[0.02em] mt-1.5">
                          {preset.title}
                        </p>
                        <p className="font-mono text-[11px] mt-0.5 opacity-75 truncate">
                          {preset.error_code}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Custom Alert Drawer */}
              <div className="mt-auto border-t border-[var(--ink)] bg-[var(--paper-recessed)] p-3">
                <button
                  type="button"
                  onClick={() => setCustomDrawerOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between font-mono text-xs font-bold uppercase tracking-[0.06em] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Plus className="h-3.5 w-3.5" />
                    CUSTOM ALERT {"//"} PASTE LOG
                  </span>
                  {customDrawerOpen ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                {customDrawerOpen && (
                  <form onSubmit={applyCustomAlert} className="mt-3 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customService}
                        onChange={(e) => setCustomService(e.target.value)}
                        placeholder="service"
                        aria-label="Custom service name"
                        className="border border-[var(--ink)] bg-[var(--paper)] px-2 py-1.5 font-mono text-xs focus:outline-2 focus:outline-[var(--hazard)]"
                      />
                      <select
                        value={customSeverity}
                        onChange={(e) =>
                          setCustomSeverity(e.target.value as Severity)
                        }
                        aria-label="Custom alert severity"
                        className="border border-[var(--ink)] bg-[var(--paper)] px-2 py-1.5 font-mono text-xs focus:outline-2 focus:outline-[var(--hazard)]"
                      >
                        <option value="SEV-1">SEV-1</option>
                        <option value="SEV-2">SEV-2</option>
                        <option value="SEV-3">SEV-3</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      value={customErrorCode}
                      onChange={(e) => setCustomErrorCode(e.target.value)}
                      placeholder="ERROR_CODE"
                      aria-label="Custom error code"
                      className="w-full border border-[var(--ink)] bg-[var(--paper)] px-2 py-1.5 font-mono text-xs focus:outline-2 focus:outline-[var(--hazard)]"
                    />
                    <textarea
                      rows={3}
                      value={customRawLog}
                      onChange={(e) => setCustomRawLog(e.target.value)}
                      placeholder="Paste raw stack trace or log..."
                      aria-label="Custom raw log"
                      className="w-full border border-[var(--ink)] bg-[var(--paper)] px-2 py-1.5 font-mono text-xs focus:outline-2 focus:outline-[var(--hazard)]"
                    />
                    <button
                      type="submit"
                      className="w-full bg-[var(--ink)] hover:bg-[var(--hazard)] text-[var(--paper)] hover:text-[var(--hazard-ink)] font-mono text-xs font-bold uppercase tracking-[0.06em] py-2 transition-colors cursor-pointer"
                    >
                      LOAD INTO TRIAGE &gt;&gt;&gt;
                    </button>
                  </form>
                )}
              </div>
            </section>

            {/* CENTER PANE (45% -> 5 cols): Diagnosis & Resolution Loop */}
            <section className="lg:col-span-5 bg-[var(--paper)] flex flex-col divide-y divide-[var(--ink)]">
              {/* Active Alert Header + Raw Log */}
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.06em]">
                      <span
                        className={`px-2 py-0.5 font-bold border ${severityBadgeClass(
                          selectedAlert.severity
                        )}`}
                      >
                        {selectedAlert.severity}
                      </span>
                      <span className="font-bold">{selectedAlert.service}</span>
                      <span>{"///"}</span>
                      <span>{selectedAlert.alert_id}</span>
                    </div>
                    <h2 className="font-display text-2xl uppercase tracking-[-0.03em] leading-[0.95] mt-2">
                      {selectedAlert.title}
                    </h2>
                  </div>
                  <div className="border border-[var(--ink)] bg-[var(--paper-recessed)] px-2.5 py-1 font-mono text-[11px] uppercase">
                    <data value={selectedAlert.timestamp}>
                      {selectedAlert.timestamp}
                    </data>
                  </div>
                </div>

                {/* Recessed Paper Raw Log Printout */}
                <div className="border-2 border-[var(--ink)] bg-[var(--paper-recessed)] p-3">
                  <div className="flex items-center justify-between border-b border-[var(--ink)] pb-1.5 mb-2 font-mono text-[10px] font-bold uppercase tracking-[0.08em]">
                    <span>ERR {"//"} {selectedAlert.error_code}</span>
                    <button
                      type="button"
                      onClick={handleCopyRawLog}
                      className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-1.5 py-0.5 cursor-pointer"
                    >
                      {copiedRawLog ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--hazard)]" />
                          COPIED
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          COPY LOG
                        </>
                      )}
                    </button>
                  </div>
                  <samp className="block font-mono text-xs leading-relaxed break-words">
                    {selectedAlert.raw_log}
                  </samp>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <dl className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.06em]">
                    <dt className="text-[var(--ink-muted)]">PIPELINE:</dt>
                    <dd
                      className={`font-bold ${
                        useMemory ? "text-[var(--ink)]" : "text-[var(--hazard)]"
                      }`}
                    >
                      {useMemory
                        ? "HINDSIGHT TEMPR + REFLECT"
                        : "STATELESS BASELINE"}
                    </dd>
                  </dl>

                  <button
                    type="button"
                    onClick={() => handleAnalyzeIncident()}
                    disabled={triaging}
                    title="Analyze Incident (Ctrl+Enter)"
                    className="inline-flex items-center gap-2 bg-[var(--ink)] hover:bg-[var(--hazard)] disabled:opacity-60 text-[var(--paper)] hover:text-[var(--hazard-ink)] px-5 py-2.5 font-mono text-xs font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)]"
                  >
                    {triaging ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ANALYZING...
                      </>
                    ) : (
                      <>ANALYZE INCIDENT &gt;&gt;&gt;</>
                    )}
                  </button>
                </div>

                {triageError && (
                  <div className="border-2 border-[var(--hazard)] bg-[var(--paper-recessed)] px-3 py-2 font-mono text-xs font-semibold text-[var(--hazard)]">
                    [ERR] {triageError}
                  </div>
                )}
              </div>

              {/* Triage Output Section */}
              {triageResult && (
                <div className="divide-y divide-[var(--ink)]">
                  {/* Root Cause Hypothesis + Export Controls */}
                  <div className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em]">
                        [ ROOT CAUSE HYPOTHESIS ]
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] uppercase">
                        <span
                          className={`px-2 py-0.5 font-bold border ${confidenceBadgeClass(
                            triageResult.confidence
                          )}`}
                        >
                          {triageResult.confidence} CONFIDENCE
                        </span>
                        <data
                          value={triageResult.latency_ms}
                          className="border border-[var(--ink)] bg-[var(--paper-recessed)] px-2 py-0.5 font-bold"
                        >
                          {triageResult.latency_ms} MS
                        </data>
                        {triageResult.model_used && (
                          <span className="border border-[var(--ink)] bg-[var(--paper)] px-2 py-0.5">
                            {triageResult.model_used}
                          </span>
                        )}
                      </div>
                    </div>

                    <output className="block text-sm font-medium leading-relaxed">
                      {triageResult.root_cause_hypothesis}
                    </output>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {triageResult.affected_dependencies.length > 0 && (
                          <>
                            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] mr-1">
                              BLAST RADIUS:
                            </span>
                            {triageResult.affected_dependencies.map((dep) => (
                              <span
                                key={dep}
                                className="font-mono text-[11px] border border-[var(--ink)] bg-[var(--paper-recessed)] px-2 py-0.5 font-semibold"
                              >
                                {dep}
                              </span>
                            ))}
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleExportMarkdown(selectedAlert, triageResult)
                          }
                          className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--paper-recessed)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          .MD
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleExportJson(selectedAlert, triageResult)
                          }
                          className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--paper-recessed)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          .JSON
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Dead-End Warning Block */}
                  {triageResult.do_not_try.length > 0 ? (
                    <div className="p-4 bg-[var(--paper)]">
                      <div className="border-2 border-[var(--hazard)]">
                        <div className="bg-[var(--hazard)] text-[var(--hazard-ink)] px-3 py-2 flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.08em]">
                          <Ban className="h-4 w-4 shrink-0" />
                          <span>
                            [ ! ] SKIP THESE DEAD ENDS (LEARNED FROM PAST
                            FAILURES)
                          </span>
                        </div>
                        <ul className="p-3 bg-[var(--paper-recessed)] space-y-2">
                          {triageResult.do_not_try.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2 font-mono text-xs font-semibold"
                            >
                              <AlertTriangle className="h-3.5 w-3.5 text-[var(--hazard)] shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : (
                    <div className="px-4 py-3 bg-[var(--paper-recessed)] font-mono text-xs flex items-center gap-2">
                      <Ban className="h-3.5 w-3.5 text-[var(--hazard)] shrink-0" />
                      <span>
                        {triageResult.memory_used
                          ? "NO PRIOR FAILED DEAD-ENDS RECORDED FOR THIS PATTERN YET."
                          : "STATELESS MODE HAS ZERO VISIBILITY INTO FAILED DEBUGGING DEAD-ENDS."}
                      </span>
                    </div>
                  )}

                  {/* Recommended Mitigation Commands */}
                  <div className="p-4 space-y-2.5">
                    <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em] flex items-center gap-2">
                      <Terminal className="h-3.5 w-3.5" />
                      [ RECOMMENDED MITIGATION STEPS ]
                    </h3>
                    <div className="divide-y divide-[var(--ink)] border border-[var(--ink)] bg-[var(--paper-recessed)]">
                      {triageResult.recommended_actions.map((step, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-2 p-2.5"
                        >
                          <code className="font-mono text-xs leading-relaxed break-words">
                            {String(idx + 1).padStart(2, "0")}. {step}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyCommand(step, idx)}
                            title="Copy step"
                            className="shrink-0 border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2 py-1 font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            {copiedIndex === idx ? (
                              <>
                                <Check className="h-3 w-3 text-[var(--hazard)]" />
                                OK
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                COPY
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Verify & Teach Agent Panel */}
              <form onSubmit={handleResolveSubmit} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ink)] pb-2.5">
                  <div>
                    <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em]">
                      [ VERIFY &amp; TEACH AGENT {"//"} POST-MORTEM GATE ]
                    </h3>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)] mt-0.5">
                      SYNCHRONOUSLY RETAINS VERIFIED FIX + DEAD-ENDS TO
                      HINDSIGHT
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handlePrefillAct2}
                    className="border-2 border-[var(--ink)] bg-[var(--paper-recessed)] hover:bg-[var(--hazard)] hover:text-[var(--hazard-ink)] hover:border-[var(--hazard)] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.04em] transition-colors cursor-pointer"
                  >
                    + PRE-FILL ACT 2 RESOLUTION
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-mono text-[10px] font-bold uppercase tracking-[0.08em] mb-1">
                      INCIDENT_ID
                    </label>
                    <input
                      type="text"
                      value={incidentId}
                      onChange={(e) => setIncidentId(e.target.value)}
                      className="w-full border border-[var(--ink)] bg-[var(--paper-recessed)] px-2.5 py-1.5 font-mono text-xs focus:bg-[var(--paper)] focus:outline-2 focus:outline-[var(--hazard)]"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[10px] font-bold uppercase tracking-[0.08em] mb-1">
                      VERIFYING ENGINEER
                    </label>
                    <input
                      type="text"
                      value={engineer}
                      onChange={(e) => setEngineer(e.target.value)}
                      className="w-full border border-[var(--ink)] bg-[var(--paper-recessed)] px-2.5 py-1.5 font-mono text-xs focus:bg-[var(--paper)] focus:outline-2 focus:outline-[var(--hazard)]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-bold uppercase tracking-[0.08em] mb-1">
                    VERIFIED ROOT CAUSE
                  </label>
                  <textarea
                    rows={2}
                    value={rootCause}
                    onChange={(e) => setRootCause(e.target.value)}
                    placeholder="Exact underlying cause confirmed in production..."
                    className="w-full border border-[var(--ink)] bg-[var(--paper-recessed)] px-2.5 py-1.5 font-mono text-xs focus:bg-[var(--paper)] focus:outline-2 focus:outline-[var(--hazard)]"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-bold uppercase tracking-[0.08em] mb-1">
                    FAILED DEAD-ENDS (ONE PER LINE)
                  </label>
                  <textarea
                    rows={2}
                    value={deadEndsText}
                    onChange={(e) => setDeadEndsText(e.target.value)}
                    placeholder="Restarting checkout-api pods wasted 12 minutes"
                    className="w-full border border-[var(--ink)] bg-[var(--paper-recessed)] px-2.5 py-1.5 font-mono text-xs focus:bg-[var(--paper)] focus:outline-2 focus:outline-[var(--hazard)]"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-bold uppercase tracking-[0.08em] mb-1">
                    VERIFIED FIX (CLI / CONFIG)
                  </label>
                  <textarea
                    rows={2}
                    value={verifiedFix}
                    onChange={(e) => setVerifiedFix(e.target.value)}
                    placeholder="Exact commands or config flags that restored service..."
                    className="w-full border border-[var(--ink)] bg-[var(--paper-recessed)] px-2.5 py-1.5 font-mono text-xs focus:bg-[var(--paper)] focus:outline-2 focus:outline-[var(--hazard)]"
                  />
                </div>

                {resolveError && (
                  <div className="border-2 border-[var(--hazard)] bg-[var(--paper-recessed)] px-3 py-2 font-mono text-xs font-bold text-[var(--hazard)]">
                    [ERR] {resolveError}
                  </div>
                )}

                {resolveSuccess && (
                  <div className="border-2 border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] px-3 py-2 font-mono text-xs font-bold flex items-center gap-2">
                    <CheckSquare className="h-4 w-4 text-[var(--hazard)] shrink-0" />
                    <span>[LEARNED] {resolveSuccess}</span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={resolving}
                    className="inline-flex items-center gap-2 border-2 border-[var(--ink)] bg-[var(--ink)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] disabled:opacity-60 text-[var(--paper)] hover:text-[var(--hazard-ink)] px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-[0.06em] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hazard)]"
                  >
                    {resolving ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        RETAINING...
                      </>
                    ) : (
                      <>
                        <Database className="h-3.5 w-3.5" />
                        VERIFY FIX &amp; COMMIT TO HINDSIGHT &gt;&gt;&gt;
                      </>
                    )}
                  </button>
                </div>
              </form>
            </section>

            {/* RIGHT PANE (30% -> 4 cols): Hindsight Memory Inspector */}
            <aside className="lg:col-span-4 bg-[var(--paper)] flex flex-col">
              <div className="px-3.5 py-2.5 border-b border-[var(--ink)] bg-[var(--paper-recessed)] flex items-center justify-between">
                <h2 className="font-mono text-xs font-bold uppercase tracking-[0.08em] flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5" />
                  [ 03 {"//"} MEMORY INSPECTOR ]
                </h2>
                <span
                  className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 border border-[var(--ink)] ${
                    useMemory
                      ? "bg-[var(--ink)] text-[var(--paper)]"
                      : "bg-[var(--paper)] text-[var(--hazard)]"
                  }`}
                >
                  {useMemory ? "TEMPR ACTIVE" : "STATELESS"}
                </span>
              </div>

              <div className="p-4 space-y-4">
                {!useMemory ? (
                  <div className="border-2 border-[var(--ink)] bg-[var(--paper-recessed)] p-5 space-y-2">
                    <p className="font-mono text-xs font-bold uppercase tracking-[0.06em] text-[var(--hazard)]">
                      [ STATELESS MODE ACTIVE ]
                    </p>
                    <p className="text-xs font-semibold">
                      Generic LLM only. Zero historical context retrieved.
                    </p>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                      Toggle MEMORY to ON in the masthead (or press M) and
                      re-run ANALYZE INCIDENT to inspect recalled World Facts,
                      Experiences, Observations, and Citations.
                    </p>
                  </div>
                ) : !triageResult ? (
                  <div className="border border-[var(--ink)] bg-[var(--paper-recessed)] p-5 space-y-2">
                    <p className="font-mono text-xs font-bold uppercase tracking-[0.06em]">
                      [ BANK READY {"//"} {health?.bank_id ?? "prod-sre-bank"} ]
                    </p>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                      Click ANALYZE INCIDENT (or press Ctrl+Enter) to execute
                      TEMPR 4-way recall and reflect over stored SRE memories.
                    </p>
                  </div>
                ) : !triageResult.memory_used ? (
                  <div className="border border-[var(--ink)] bg-[var(--paper-recessed)] p-5 space-y-2">
                    <p className="font-mono text-xs font-bold uppercase tracking-[0.06em]">
                      [ LAST RUN WAS STATELESS ]
                    </p>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                      Re-run ANALYZE INCIDENT now with Memory ON to populate
                      recalled evidence.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* 1. Retrieved Memories */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between border-b border-[var(--ink)] pb-1.5">
                        <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em]">
                          RETRIEVED MEMORIES
                        </h3>
                        <data
                          value={triageResult.recalled_memories.length}
                          className="font-mono text-[11px] font-bold"
                        >
                          [{triageResult.recalled_memories.length}]
                        </data>
                      </div>

                      {triageResult.recalled_memories.length === 0 ? (
                        <p className="font-mono text-xs text-[var(--ink-muted)]">
                          0 MEMORIES MATCHED QUERY.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                          {(
                            [
                              "world_fact",
                              "experience",
                              "observation",
                              "unknown",
                            ] as const
                          ).map((tier) =>
                            groupedMemories[tier].map((mem) => {
                              const meta = memoryTypeMeta(mem.memory_type);
                              return (
                                <div
                                  key={mem.id}
                                  className="border border-[var(--ink)] bg-[var(--paper-recessed)] p-2.5 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={`font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 border ${meta.badgeClass}`}
                                    >
                                      {meta.label}
                                    </span>
                                    {typeof mem.score === "number" && (
                                      <data
                                        value={mem.score}
                                        className="font-mono text-[10px] font-bold"
                                      >
                                        SCORE {mem.score.toFixed(3)}
                                      </data>
                                    )}
                                  </div>
                                  <p className="font-mono text-[11px] leading-relaxed">
                                    {mem.text}
                                  </p>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>

                    {/* 2. Hindsight Reflection Synthesis */}
                    <div className="space-y-2 pt-2 border-t border-[var(--ink)]">
                      <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em]">
                        REFLECTION SYNTHESIS
                      </h3>
                      <output className="block border border-[var(--ink)] bg-[var(--paper-recessed)] p-3 font-mono text-[11px] whitespace-pre-wrap leading-relaxed max-h-[220px] overflow-y-auto">
                        {triageResult.hindsight_reflection ||
                          "No reflection text returned."}
                      </output>
                    </div>

                    {/* 3. Evidence Citations */}
                    <div className="space-y-2 pt-2 border-t border-[var(--ink)]">
                      <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em]">
                        EVIDENCE CITATIONS (BASED_ON)
                      </h3>
                      {triageResult.citations.length === 0 ? (
                        <p className="font-mono text-xs text-[var(--ink-muted)]">
                          NO SOURCE CITATIONS RETURNED.
                        </p>
                      ) : (
                        <ul className="divide-y divide-[var(--ink)] border border-[var(--ink)] bg-[var(--paper-recessed)] max-h-[200px] overflow-y-auto">
                          {triageResult.citations.map((cite, idx) => (
                            <li
                              key={idx}
                              className="px-2.5 py-1.5 font-mono text-[11px] leading-snug"
                            >
                              {String(idx + 1).padStart(2, "0")} {"//"} {cite}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            </aside>
          </div>
        </main>
      ) : activeTab === "runbooks" ? (
        /* LIVING RUNBOOKS TAB */
        <main
          id="main-content"
          className="flex-1 max-w-5xl w-full mx-auto p-4 lg:p-6"
        >
          <div className="border-2 border-[var(--ink)] bg-[var(--paper)]">
            <div className="p-4 border-b border-[var(--ink)] bg-[var(--paper-recessed)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl uppercase tracking-[-0.03em] leading-none">
                    LIVING SERVICE RUNBOOKS
                  </h2>
                  <p className="font-mono text-[11px] uppercase tracking-[0.06em] mt-1.5 text-[var(--ink-muted)]">
                    AUTO-SYNTHESIZED FROM WORLD FACTS, EXPERIENCES &amp;
                    OBSERVATIONS
                  </p>
                </div>
                <div className="flex flex-wrap gap-[1px] bg-[var(--ink)] border border-[var(--ink)]">
                  {RUNBOOK_SERVICES.map((svc) => (
                    <button
                      key={svc}
                      type="button"
                      onClick={() => handleLoadRunbook(svc)}
                      disabled={runbookLoading}
                      className={`px-3 py-2 font-mono text-xs font-bold uppercase transition-colors cursor-pointer ${
                        selectedRunbookService === svc && runbookData
                          ? "bg-[var(--ink)] text-[var(--paper)]"
                          : "bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--hazard)] hover:text-[var(--hazard-ink)]"
                      }`}
                    >
                      {svc}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Service Query Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleLoadRunbook(customRunbookService);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={customRunbookService}
                  onChange={(e) => setCustomRunbookService(e.target.value)}
                  placeholder="OR ENTER ANY MICROSERVICE NAME (E.G. ORDERS-API)..."
                  aria-label="Custom runbook microservice name"
                  className="flex-1 border border-[var(--ink)] bg-[var(--paper)] px-3 py-1.5 font-mono text-xs focus:outline-2 focus:outline-[var(--hazard)]"
                />
                <button
                  type="submit"
                  disabled={runbookLoading || !customRunbookService.trim()}
                  className="border border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] hover:text-[var(--hazard-ink)] disabled:opacity-40 px-4 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer"
                >
                  SYNTHESIZE &gt;&gt;&gt;
                </button>
              </form>
            </div>

            <div className="p-4 space-y-4">
              {runbookLoading && (
                <div className="py-12 flex items-center justify-center gap-2 font-mono text-xs uppercase font-bold">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--hazard)]" />
                  SYNTHESIZING RUNBOOK {"//"} {selectedRunbookService}...
                </div>
              )}

              {runbookError && (
                <div className="border-2 border-[var(--hazard)] bg-[var(--paper-recessed)] px-3 py-2 font-mono text-xs font-bold text-[var(--hazard)]">
                  [ERR] {runbookError}
                </div>
              )}

              {!runbookLoading && !runbookData && !runbookError && (
                <div className="border border-[var(--ink)] bg-[var(--paper-recessed)] p-10 text-center space-y-2">
                  <FileText className="h-7 w-7 mx-auto" />
                  <p className="font-mono text-xs font-bold uppercase tracking-[0.06em]">
                    SELECT A MICROSERVICE ABOVE TO SYNTHESIZE ITS LIVING
                    RUNBOOK
                  </p>
                </div>
              )}

              {!runbookLoading && runbookData && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ink)] pb-2 font-mono text-xs uppercase font-bold">
                    <span>SERVICE {"//"} {runbookData.service}</span>
                    <div className="flex items-center gap-2">
                      <data value={runbookData.latency_ms}>
                        {runbookData.latency_ms} MS
                      </data>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(
                            runbookData.runbook_markdown
                          );
                          pushToast("ok", "Copied runbook markdown");
                        }}
                        className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--paper-recessed)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2 py-1 text-[10px] cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        COPY
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerDownload(
                            `runbook-${runbookData.service}.md`,
                            runbookData.runbook_markdown,
                            "text/markdown;charset=utf-8"
                          );
                          pushToast(
                            "ok",
                            `Downloaded runbook-${runbookData.service}.md`
                          );
                        }}
                        className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--paper-recessed)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2 py-1 text-[10px] cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        .MD
                      </button>
                    </div>
                  </div>
                  <output className="block border-2 border-[var(--ink)] bg-[var(--paper-recessed)] p-4 font-mono text-xs whitespace-pre-wrap leading-relaxed">
                    {runbookData.runbook_markdown}
                  </output>
                  {runbookData.citations.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em]">
                        GROUNDED EVIDENCE [{runbookData.citations.length}]
                      </h3>
                      <ul className="divide-y divide-[var(--ink)] border border-[var(--ink)] bg-[var(--paper-recessed)]">
                        {runbookData.citations.map((c, idx) => (
                          <li
                            key={idx}
                            className="px-3 py-2 font-mono text-[11px]"
                          >
                            {String(idx + 1).padStart(2, "0")} {"//"} {c}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </main>
      ) : (
        /* HISTORY & DIFF LOG TAB */
        <HistoryTab
          history={history}
          onLoadRun={(entry) => {
            setSelectedAlert(entry.alert);
            setTriageResult(entry.output);
            setUseMemory(entry.output.memory_used);
            setActiveTab("triage");
            pushToast(
              "info",
              `Loaded triage run for ${entry.alert.service}`
            );
          }}
          onClearHistory={handleClearHistory}
          onExportRunMarkdown={handleExportMarkdown}
          onExportAllJson={() => {
            triggerDownload(
              `tracerecall-history-${Date.now()}.json`,
              JSON.stringify(history, null, 2),
              "application/json;charset=utf-8"
            );
            pushToast("ok", "Exported full session history JSON");
          }}
        />
      )}

      {/* Persistent Brutalist Footer */}
      <SiteFooter
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Toast Notifications + Modals */}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onToggleTheme={() => {
          const next = theme === "light" ? "dark" : "light";
          setTheme(next);
          pushToast("info", `Switched to ${next.toUpperCase()} theme`);
        }}
        apiUrl={apiUrl}
        onSaveApiUrl={(nextUrl) => {
          setApiBaseUrl(nextUrl);
          setApiUrl(getApiBaseUrl());
          refreshBackendData();
          pushToast("ok", `Backend URL updated to ${getApiBaseUrl()}`);
        }}
        health={health}
        healthError={healthError}
        onRefreshHealth={() => {
          refreshBackendData();
          pushToast("info", "Refreshing backend health check...");
        }}
        onResetSession={handleResetSession}
      />
    </div>
  );
}
