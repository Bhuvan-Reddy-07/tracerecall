"""FastAPI server for the TraceRecall AI Incident Response Co-Pilot."""

import time
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

import llm_service
import memory_service
from schemas import (
    AlertInput,
    AlertPreset,
    HealthResponse,
    ResolutionInput,
    ResolutionResponse,
    RunbookResponse,
    TriageOutput,
)

app = FastAPI(
    title="TraceRecall API",
    description="AI Incident Response Co-Pilot powered by Hindsight Cloud & Groq",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PRESET_ALERTS: list[AlertPreset] = [
    AlertPreset(
        alert_id="ALT-2026-001",
        title="Checkout 504 Outage",
        act_badge="Act 1",
        summary="Checkout API timing out acquiring session lock on prod-redis-01 right after midnight UTC.",
        service="checkout-api",
        severity="SEV-1",
        error_code="HTTP_504_REDIS_POOL_EXHAUSTED",
        timestamp="2026-12-18T00:07:14Z",
        raw_log=(
            "[00:07:14 UTC] ERROR checkout-api/sessionStore: Upstream timeout acquiring session lock "
            "on prod-redis-01 (10.24.8.12:6379); active clients 500/500 (maxclients reached); "
            "HTTP 504 Gateway Timeout on POST /v2/checkout/confirm (p99=15012ms)"
        ),
        use_memory=True,
    ),
    AlertPreset(
        alert_id="ALT-2026-002",
        title="Payment Webhook Lock Timeout",
        act_badge="Act 3",
        summary="Stripe payment webhooks stalling on shared Redis idempotency lock acquisition.",
        service="payment-webhook",
        severity="SEV-1",
        error_code="IDEMPOTENCY_LOCK_TIMEOUT",
        timestamp="2026-12-18T00:05:42Z",
        raw_log=(
            "[00:05:42 UTC] CRITICAL payment-webhook/stripe_handler: Stripe webhook processing P99 "
            "latency > 14,200ms; IdempotencyLockTimeout waiting for SETNX on prod-redis-01; "
            "queue depth=1,840 events"
        ),
        use_memory=True,
    ),
    AlertPreset(
        alert_id="ALT-2026-003",
        title="Auth Gateway JWKS TLS Failure",
        act_badge=None,
        summary="JWT verification failing intermittently after certificate rotation.",
        service="auth-gateway",
        severity="SEV-2",
        error_code="JWKS_TLS_HANDSHAKE_ERR",
        timestamp="2026-12-18T02:18:09Z",
        raw_log=(
            "[02:18:09 UTC] ERROR auth-gateway/jwks_client: TLS handshake failed fetching JWKS "
            "from internal-idp.prod.svc:8443 (x509: certificate signed by unknown authority); "
            "fallback prod-redis-02 cache TTL expired"
        ),
        use_memory=True,
    ),
    AlertPreset(
        alert_id="ALT-2026-004",
        title="Billing Worker Postgres Deadlock",
        act_badge=None,
        summary="Invoice reconciliation transactions deadlocking on pg-primary-01.",
        service="billing-worker",
        severity="SEV-2",
        error_code="PG_DEADLOCK_DETECTED",
        timestamp="2026-12-18T00:12:51Z",
        raw_log=(
            "[00:12:51 UTC] WARN billing-worker/reconcile_invoices: psycopg.errors.DeadlockDetected "
            "on pg-primary-01 updating table invoice_ledgers; 40 concurrent workers active"
        ),
        use_memory=True,
    ),
]


@app.get("/api/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    """Return service status, configured Hindsight bank ID, and Groq models."""
    primary, fallback = llm_service.get_models()
    return HealthResponse(
        status="ok",
        bank_id=memory_service.get_bank_id(),
        hindsight_base_url=memory_service.get_base_url(),
        hindsight_configured=memory_service.is_hindsight_configured(),
        groq_configured=llm_service.is_groq_configured(),
        primary_model=primary,
        fallback_model=fallback,
    )


@app.get("/api/alerts/presets", response_model=list[AlertPreset])
def get_alert_presets() -> list[AlertPreset]:
    """Return realistic pre-built alerts for instant demo triggering."""
    return PRESET_ALERTS


@app.post("/api/alerts/triage", response_model=TriageOutput)
def triage_alert(payload: AlertInput) -> TriageOutput:
    """Run deterministic Recall + Reflect + Groq synthesis (or stateless Groq when use_memory=False)."""
    started = time.perf_counter()

    recalled_memories = []
    reflection_text = None
    citations: list[str] = []

    try:
        if payload.use_memory:
            recalled_memories = memory_service.recall_context(
                service=payload.service,
                error_code=payload.error_code,
                raw_log=payload.raw_log,
            )
            reflection_text, citations = memory_service.reflect_incident(
                service=payload.service,
                error_code=payload.error_code,
                raw_log=payload.raw_log,
            )

        draft, model_used = llm_service.synthesize_triage(
            alert=payload,
            recalled_memories=recalled_memories,
            reflection_text=reflection_text,
            citations=citations,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Triage pipeline failed: {exc}") from exc

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return TriageOutput(
        root_cause_hypothesis=draft.root_cause_hypothesis,
        confidence=draft.confidence,
        do_not_try=draft.do_not_try,
        recommended_actions=draft.recommended_actions,
        affected_dependencies=draft.affected_dependencies,
        memory_used=payload.use_memory,
        hindsight_reflection=reflection_text,
        recalled_memories=recalled_memories,
        citations=citations,
        latency_ms=elapsed_ms,
        model_used=model_used,
    )


@app.post("/api/alerts/resolve", response_model=ResolutionResponse)
def resolve_alert(payload: ResolutionInput) -> ResolutionResponse:
    """Commit a human-verified post-mortem synchronously into Hindsight memory."""
    try:
        memory_service.retain_verified_postmortem(payload)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Failed to retain post-mortem: {exc}") from exc

    return ResolutionResponse(
        status="learned",
        message="Verified fix committed to Hindsight memory",
    )


@app.get("/api/runbooks/{service}", response_model=RunbookResponse)
def get_service_runbook(service: str) -> RunbookResponse:
    """Return an auto-synthesized living runbook for the requested microservice."""
    started = time.perf_counter()
    try:
        runbook_md, citations = memory_service.get_living_runbook(service)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Runbook synthesis failed: {exc}") from exc

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return RunbookResponse(
        service=service,
        runbook_markdown=runbook_md,
        citations=citations,
        latency_ms=elapsed_ms,
    )
