import Link from "next/link";

export default function NotFound() {
  return (
    <main className="paper-grain min-h-screen flex items-center justify-center bg-[var(--paper)] text-[var(--ink)] p-6">
      <div className="max-w-lg w-full border-2 border-[var(--ink)] bg-[var(--paper-recessed)] p-6 space-y-4">
        <div className="inline-block bg-[var(--hazard)] text-[var(--hazard-ink)] px-2.5 py-1 font-mono text-xs font-bold uppercase tracking-[0.08em]">
          [ HTTP 404 // ROUTE NOT FOUND ]
        </div>
        <h1 className="font-display text-5xl uppercase tracking-[-0.04em] leading-[0.88]">
          404 // SIGNAL LOST
        </h1>
        <p className="font-mono text-xs leading-relaxed text-[var(--ink-muted)]">
          The requested telemetry endpoint or route does not exist in this
          TraceRecall interface.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-block border-2 border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--hazard)] hover:border-[var(--hazard)] hover:text-[var(--hazard-ink)] px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-[0.08em] transition-colors"
          >
            RETURN TO WAR ROOM &gt;&gt;&gt;
          </Link>
        </div>
      </div>
    </main>
  );
}
