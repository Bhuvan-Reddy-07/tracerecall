"use client";

import React, { useState } from "react";
import {
  ArrowUp,
  Keyboard,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { DEFAULT_API_BASE, HealthResponse } from "@/lib/api";

export interface ToastMessage {
  id: string;
  tone: "ok" | "err" | "info";
  text: string;
}

export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
    >
      {toasts.map((t) => {
        const badge =
          t.tone === "err"
            ? "bg-[var(--hazard)] text-[var(--hazard-ink)]"
            : t.tone === "ok"
            ? "bg-[var(--ink)] text-[var(--paper)]"
            : "bg-[var(--paper-recessed)] text-[var(--ink)]";
        const tag =
          t.tone === "err" ? "ERR" : t.tone === "ok" ? "OK" : "SYS";

        return (
          <div
            key={t.id}
            role="status"
            className="border-2 border-[var(--ink)] bg-[var(--paper)] text-[var(--ink)] flex items-stretch justify-between"
          >
            <div className="flex items-stretch gap-2.5 min-w-0">
              <span
                className={`px-2 py-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.08em] flex items-center ${badge}`}
              >
                {tag}
              </span>
              <p className="py-2.5 pr-1 font-mono text-xs leading-snug break-words">
                {t.text}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="px-2.5 border-l border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)] transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: "CTRL + ENTER", desc: "Analyze active incident" },
  { keys: "M", desc: "Toggle Hindsight Memory ON / OFF" },
  { keys: "T", desc: "Toggle Light / Dark theme" },
  { keys: "1 / 2 / 3", desc: "Switch War Room / Runbooks / History tabs" },
  { keys: "?", desc: "Open or close keyboard shortcuts" },
  { keys: "ESC", desc: "Close open dialogs or custom log drawer" },
];

export function ShortcutsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="max-w-lg w-full border-2 border-[var(--ink)] bg-[var(--paper)] text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b-2 border-[var(--ink)] bg-[var(--paper-recessed)] flex items-center justify-between">
          <h2
            id="shortcuts-modal-title"
            className="font-mono text-xs font-bold uppercase tracking-[0.08em] flex items-center gap-2"
          >
            <Keyboard className="h-4 w-4 text-[var(--hazard)]" />
            [ KEYBOARD SHORTCUTS {"//"} COMMANDS ]
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] p-1 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="divide-y divide-[var(--ink)]">
          {SHORTCUTS.map((item) => (
            <div
              key={item.keys}
              className="px-4 py-2.5 flex items-center justify-between gap-4"
            >
              <span className="font-mono text-xs">{item.desc}</span>
              <kbd className="border border-[var(--ink)] bg-[var(--paper-recessed)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase shrink-0">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>

        <div className="px-4 py-3 border-t border-[var(--ink)] bg-[var(--paper-recessed)] flex items-center justify-between font-mono text-[11px] text-[var(--ink-muted)]">
          <span>SHORTCUTS DISABLED WHILE TYPING IN INPUTS</span>
          <button
            type="button"
            onClick={onClose}
            className="border border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] px-3 py-1 font-bold uppercase cursor-pointer"
          >
            CLOSE [ESC]
          </button>
        </div>
      </div>
    </div>
  );
}

function SettingsModalBody({
  onClose,
  theme,
  onToggleTheme,
  apiUrl,
  onSaveApiUrl,
  health,
  healthError,
  onRefreshHealth,
  onResetSession,
}: {
  onClose: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  apiUrl: string;
  onSaveApiUrl: (nextUrl: string) => void;
  health: HealthResponse | null;
  healthError: string | null;
  onRefreshHealth: () => void;
  onResetSession: () => void;
}) {
  const [draftUrl, setDraftUrl] = useState(apiUrl);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="max-w-xl w-full border-2 border-[var(--ink)] bg-[var(--paper)] text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b-2 border-[var(--ink)] bg-[var(--paper-recessed)] flex items-center justify-between">
          <h2
            id="settings-modal-title"
            className="font-mono text-xs font-bold uppercase tracking-[0.08em] flex items-center gap-2"
          >
            <Settings className="h-4 w-4 text-[var(--hazard)]" />
            [ SYSTEM CONFIGURATION {"//"} PREFERENCES ]
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings dialog"
            className="border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] p-1 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Theme Substrate */}
          <div className="flex items-center justify-between gap-4 border border-[var(--ink)] bg-[var(--paper-recessed)] p-3">
            <div>
              <p className="font-mono text-xs font-bold uppercase">
                DISPLAY SUBSTRATE
              </p>
              <p className="font-mono text-[11px] text-[var(--ink-muted)] mt-0.5">
                {theme === "light"
                  ? "SWISS INDUSTRIAL PRINT (#F4F4F0 PAPER)"
                  : "TACTICAL TELEMETRY CRT (#121212 DARK)"}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="border-2 border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] hover:text-[var(--hazard-ink)] px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer transition-colors"
            >
              SWITCH TO {theme === "light" ? "DARK" : "LIGHT"}
            </button>
          </div>

          {/* Backend API Endpoint */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSaveApiUrl(draftUrl || DEFAULT_API_BASE);
            }}
            className="space-y-2 border border-[var(--ink)] bg-[var(--paper-recessed)] p-3"
          >
            <label className="block font-mono text-[10px] font-bold uppercase tracking-[0.08em]">
              FASTAPI BACKEND BASE URL
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder={DEFAULT_API_BASE}
                className="flex-1 border border-[var(--ink)] bg-[var(--paper)] px-2.5 py-1.5 font-mono text-xs focus:outline-2 focus:outline-[var(--hazard)]"
              />
              <button
                type="submit"
                className="border border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] hover:text-[var(--hazard-ink)] px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer"
              >
                APPLY
              </button>
            </div>
          </form>

          {/* Live Runtime Telemetry Status */}
          <div className="border border-[var(--ink)] bg-[var(--paper-recessed)] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em]">
                RUNTIME HEALTH DIAGNOSTICS
              </span>
              <button
                type="button"
                onClick={onRefreshHealth}
                className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                PING
              </button>
            </div>

            {healthError ? (
              <p className="font-mono text-xs text-[var(--hazard)] font-bold">
                UNREACHABLE: {healthError}
              </p>
            ) : health ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px]">
                <dt className="text-[var(--ink-muted)]">HINDSIGHT BANK:</dt>
                <dd className="font-bold">{health.bank_id}</dd>
                <dt className="text-[var(--ink-muted)]">HINDSIGHT KEY:</dt>
                <dd className="font-bold">
                  {health.hindsight_configured ? "CONFIGURED" : "MISSING"}
                </dd>
                <dt className="text-[var(--ink-muted)]">GROQ KEY:</dt>
                <dd className="font-bold">
                  {health.groq_configured ? "CONFIGURED" : "MISSING"}
                </dd>
                <dt className="text-[var(--ink-muted)]">PRIMARY LLM:</dt>
                <dd className="truncate">{health.primary_model}</dd>
                <dt className="text-[var(--ink-muted)]">FALLBACK LLM:</dt>
                <dd className="truncate">{health.fallback_model}</dd>
              </dl>
            ) : (
              <p className="font-mono text-xs">CHECKING...</p>
            )}
          </div>

          {/* Local Storage Reset */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={onResetSession}
              className="inline-flex items-center gap-1.5 border border-[var(--hazard)] text-[var(--hazard)] hover:bg-[var(--hazard)] hover:text-[var(--hazard-ink)] px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              CLEAR LOCAL HISTORY &amp; RESOLVED FLAGS
            </button>
            <button
              type="button"
              onClick={onClose}
              className="border border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] px-4 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer"
            >
              DONE
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsModal(props: {
  open: boolean;
  onClose: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  apiUrl: string;
  onSaveApiUrl: (nextUrl: string) => void;
  health: HealthResponse | null;
  healthError: string | null;
  onRefreshHealth: () => void;
  onResetSession: () => void;
}) {
  if (!props.open) return null;
  return <SettingsModalBody key={props.apiUrl} {...props} />;
}

export function SiteFooter({
  onOpenShortcuts,
  onOpenSettings,
}: {
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <footer className="border-t-2 border-[var(--ink)] bg-[var(--paper-recessed)] px-4 py-3 font-mono text-[11px] uppercase tracking-[0.06em]">
      <div className="max-w-[1640px] mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-bold">TRACERECALL // HACKWITHHYDERABAD 4.0</span>
          <span className="text-[var(--ink-muted)]">{"///"}</span>
          <span className="text-[var(--ink-muted)]">
            FASTAPI + HINDSIGHT CLOUD + GROQ + NEXT.JS
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2.5 py-1 font-bold cursor-pointer transition-colors"
          >
            [ ? ] SHORTCUTS
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2.5 py-1 font-bold cursor-pointer transition-colors"
          >
            [ CONFIG ]
          </button>
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] hover:text-[var(--hazard-ink)] px-2.5 py-1 font-bold cursor-pointer transition-colors"
          >
            <ArrowUp className="h-3 w-3" />
            TOP
          </button>
        </div>
      </div>
    </footer>
  );
}
