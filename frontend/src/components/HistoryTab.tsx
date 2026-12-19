"use client";

import React, { useMemo } from "react";
import { Download, History, RotateCcw, Trash2 } from "lucide-react";
import { AlertPreset, TriageOutput } from "@/lib/api";

export interface TriageHistoryEntry {
  id: string;
  createdAt: string;
  alert: AlertPreset;
  output: TriageOutput;
}

export function HistoryTab({
  history,
  onLoadRun,
  onClearHistory,
  onExportRunMarkdown,
  onExportAllJson,
}: {
  history: TriageHistoryEntry[];
  onLoadRun: (entry: TriageHistoryEntry) => void;
  onClearHistory: () => void;
  onExportRunMarkdown: (alert: AlertPreset, output: TriageOutput) => void;
  onExportAllJson: () => void;
}) {
  const stats = useMemo(() => {
    const total = history.length;
    const withMemory = history.filter((h) => h.output.memory_used).length;
    const stateless = total - withMemory;
    const avgLatency =
      total > 0
        ? Math.round(
            history.reduce((acc, h) => acc + h.output.latency_ms, 0) / total
          )
        : 0;
    return { total, withMemory, stateless, avgLatency };
  }, [history]);

  const latestMemoryOn = useMemo(
    () => history.find((h) => h.output.memory_used) ?? null,
    [history]
  );
  const latestMemoryOff = useMemo(
    () => history.find((h) => !h.output.memory_used) ?? null,
    [history]
  );

  return (
    <main
      id="main-content"
      className="flex-1 max-w-6xl w-full mx-auto p-4 lg:p-6 space-y-4"
    >
      <div className="border-2 border-[var(--ink)] bg-[var(--paper)]">
        {/* Header */}
        <div className="p-4 border-b border-[var(--ink)] bg-[var(--paper-recessed)] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl uppercase tracking-[-0.03em] leading-none">
              TRIAGE HISTORY &amp; DIFF LOG
            </h2>
            <p className="font-mono text-[11px] uppercase tracking-[0.06em] mt-1.5 text-[var(--ink-muted)]">
              LOCAL SESSION AUDIT LOG {"//"} COMPARE MEMORY OFF VS MEMORY ON
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportAllJson}
              disabled={history.length === 0}
              className="inline-flex items-center gap-1.5 border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] disabled:opacity-40 px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              EXPORT ALL .JSON
            </button>
            <button
              type="button"
              onClick={onClearHistory}
              disabled={history.length === 0}
              className="inline-flex items-center gap-1.5 border border-[var(--hazard)] text-[var(--hazard)] hover:bg-[var(--hazard)] hover:text-[var(--hazard-ink)] disabled:opacity-40 px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              CLEAR LOG
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-[1px] bg-[var(--ink)] border-b border-[var(--ink)]">
          <div className="bg-[var(--paper)] p-3">
            <p className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
              TOTAL TRIAGE RUNS
            </p>
            <data
              value={stats.total}
              className="font-display text-2xl block mt-1"
            >
              {stats.total}
            </data>
          </div>
          <div className="bg-[var(--paper)] p-3">
            <p className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
              MEMORY ON [TEMPR]
            </p>
            <data
              value={stats.withMemory}
              className="font-display text-2xl block mt-1"
            >
              {stats.withMemory}
            </data>
          </div>
          <div className="bg-[var(--paper)] p-3">
            <p className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
              MEMORY OFF [STATELESS]
            </p>
            <data
              value={stats.stateless}
              className="font-display text-2xl block mt-1"
            >
              {stats.stateless}
            </data>
          </div>
          <div className="bg-[var(--paper)] p-3">
            <p className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
              AVG LATENCY (MS)
            </p>
            <data
              value={stats.avgLatency}
              className="font-display text-2xl block mt-1"
            >
              {stats.avgLatency}
            </data>
          </div>
        </div>

        {/* Side-by-Side Stateless vs Memory Comparison */}
        {latestMemoryOff && latestMemoryOn && (
          <div className="p-4 border-b border-[var(--ink)] bg-[var(--paper-recessed)] space-y-3">
            <h3 className="font-mono text-xs font-bold uppercase tracking-[0.08em]">
              [ LATEST BEFORE {"//"} AFTER MEMORY COMPARISON ]
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-[1px] bg-[var(--ink)] border border-[var(--ink)]">
              <div className="bg-[var(--paper)] p-3.5 space-y-2">
                <div className="flex items-center justify-between font-mono text-[11px] font-bold">
                  <span className="text-[var(--hazard)]">
                    MEMORY OFF // STATELESS
                  </span>
                  <span>
                    {latestMemoryOff.alert.service} ({latestMemoryOff.output.confidence})
                  </span>
                </div>
                <p className="text-xs leading-relaxed">
                  {latestMemoryOff.output.root_cause_hypothesis}
                </p>
                <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                  DEAD ENDS FLAGGED: {latestMemoryOff.output.do_not_try.length} | RECALLED:{" "}
                  {latestMemoryOff.output.recalled_memories.length}
                </p>
              </div>
              <div className="bg-[var(--paper)] p-3.5 space-y-2">
                <div className="flex items-center justify-between font-mono text-[11px] font-bold">
                  <span>MEMORY ON // HINDSIGHT TEMPR</span>
                  <span>
                    {latestMemoryOn.alert.service} ({latestMemoryOn.output.confidence})
                  </span>
                </div>
                <p className="text-xs leading-relaxed">
                  {latestMemoryOn.output.root_cause_hypothesis}
                </p>
                <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                  DEAD ENDS FLAGGED: {latestMemoryOn.output.do_not_try.length} | RECALLED:{" "}
                  {latestMemoryOn.output.recalled_memories.length}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Run Feed */}
        <div className="p-4">
          {history.length === 0 ? (
            <div className="border border-[var(--ink)] bg-[var(--paper-recessed)] p-10 text-center space-y-2">
              <History className="h-7 w-7 mx-auto" />
              <p className="font-mono text-xs font-bold uppercase tracking-[0.06em]">
                NO TRIAGE RUNS RECORDED IN THIS SESSION YET
              </p>
              <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                Analyze an incident in the War Room to log results and compare Memory OFF vs Memory ON outputs here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--ink)] border border-[var(--ink)]">
              {history.map((entry) => (
                <div
                  key={entry.id}
                  className="p-3.5 bg-[var(--paper)] hover:bg-[var(--paper-recessed)] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase">
                      <span
                        className={`px-1.5 py-0.5 font-bold border border-[var(--ink)] ${
                          entry.output.memory_used
                            ? "bg-[var(--ink)] text-[var(--paper)]"
                            : "bg-[var(--hazard)] text-[var(--hazard-ink)]"
                        }`}
                      >
                        {entry.output.memory_used ? "MEMORY ON" : "STATELESS"}
                      </span>
                      <span className="font-bold">{entry.alert.service}</span>
                      <span>{"///"}</span>
                      <span>{entry.alert.error_code}</span>
                      <span>{"///"}</span>
                      <span>{entry.output.latency_ms} MS</span>
                    </div>
                    <p className="text-xs font-medium truncate">
                      {entry.output.root_cause_hypothesis}
                    </p>
                    <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                      {new Date(entry.createdAt).toLocaleString()} {"//"} CONFIDENCE:{" "}
                      {entry.output.confidence} {"//"} DEAD-ENDS:{" "}
                      {entry.output.do_not_try.length}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onExportRunMarkdown(entry.alert, entry.output)
                      }
                      className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      .MD
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadRun(entry)}
                      className="inline-flex items-center gap-1 border border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] hover:text-[var(--hazard-ink)] px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      LOAD
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
