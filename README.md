# TraceRecall — AI Incident Response Co-Pilot

> **Turning post-mortem amnesia into compounding institutional SRE memory.**

TraceRecall is an Incident Response Co-Pilot built for **HackwithHyderabad 4.0**. When a production outage fires at 2 AM, generic LLMs only return StackOverflow-style checklists ("restart pods, check network latency") because they lack knowledge of *your* infrastructure topology, past failures, and verified fixes. TraceRecall pairs **Hindsight Cloud** structured epistemic memory with **Groq** deterministic JSON synthesis inside an industrial brutalist 3-pane War Room dashboard.

---

## Architecture

```mermaid
flowchart LR
    UI["Next.js 3-Pane War Room UI<br/>(Alerts | Triage & Teach | Memory Inspector | History & Runbooks)"]
    API["FastAPI Backend<br/>/api/alerts/triage, /resolve, /runbooks"]
    HS["Hindsight Cloud (prod-sre-bank)<br/>TEMPR Recall + Reflect + Retain"]
    GROQ["Groq LPU Inference<br/>gpt-oss-120b -> qwen3-32b fallback"]

    UI -->|POST /api/alerts/triage| API
    API -->|1. recall() + reflect()| HS
    HS -->|World Facts, Experiences, Observations, Citations| API
    API -->|2. Structured JSON Synthesis| GROQ
    GROQ -->|Validated TriageOutput| API
    API -->|Diagnosis + Dead Ends + Memory Evidence| UI
    UI -->|POST /api/alerts/resolve| API
    API -->|3. Synchronous retain()| HS
```

---

## How Hindsight Memory Works in TraceRecall

Instead of dumping raw ticket text into a flat vector store (RAG), TraceRecall separates SRE knowledge across Hindsight's structured memory tiers inside a single unified bank (`prod-sre-bank`) configured with `disposition_skepticism=4` and `disposition_literalism=4`:

1. **`retain` (Human-Gated Post-Mortem Ingestion):**
   - Stores infrastructure topology (`World Facts`) and verified outage resolutions (`Experiences`).
   - Only human-verified resolutions from the **Verify & Teach Agent** form are committed (`retain_async=False` during live triage so downstream services recall the fix immediately), preventing epistemic poisoning from wrong debugging guesses.
2. **`recall` (TEMPR 4-Way Parallel Retrieval):**
   - Runs semantic vector search, **BM25 exact keyword matching** (e.g., `HTTP_504_REDIS_POOL_EXHAUSTED`, `prod-redis-01`), **entity/causal graph traversal**, and **temporal filtering** in parallel, fusing them with ranking scores (`scores.final`).
3. **`reflect` (Evidence-Grounded Diagnosis & Living Runbooks):**
   - Reasons over recalled facts, consolidated `Observations`, and `based_on` source provenance to flag exact **dead-ends to skip** (e.g., *"Do NOT restart `checkout-api` pods"*) and synthesize service-level **Living Runbooks** (`GET /api/runbooks/{service}`).

---

## Project Layout

```text
tracerecall/
├── backend/
│   ├── .env.example                 # Template environment variables
│   ├── requirements.txt             # Python dependencies
│   ├── schemas.py                   # Strict Pydantic API contracts
│   ├── memory_service.py            # Hindsight Cloud retain / recall / reflect wrapper
│   ├── llm_service.py               # Groq JSON synthesis + qwen3-32b automatic fallback
│   ├── seed_incidents.py            # 4 topology World Facts + INC-1041..INC-1048
│   ├── reset_and_seed.py            # Clean bank reset + re-seed script for demo prep
│   ├── smoke_test.py                # End-to-end Hindsight + Groq connectivity verification
│   ├── main.py                      # FastAPI server (5 REST endpoints)
│   └── tests/test_api.py            # Offline pytest suite (7 unit/contract tests)
└── frontend/
    └── src/
        ├── lib/api.ts               # Typed backend API client + configurable base URL
        ├── components/
        │   ├── HistoryTab.tsx       # Triage history & Memory OFF vs ON diff viewer
        │   └── WarRoomOverlays.tsx  # Toasts, Settings modal, Shortcuts modal, Footer
        └── app/
            ├── globals.css          # Swiss Industrial Light + Tactical Dark theme tokens
            ├── layout.tsx           # Fonts + pre-hydration theme sync
            ├── not-found.tsx        # Styled 404 route
            └── page.tsx             # 3-Pane War Room + Living Runbooks + History tabs
```

---

## Key UI Capabilities

- **3-Pane War Room:** Incoming Alerts Feed (with search, severity filter, and custom log paste drawer), Triage Workspace (with Dead-End callouts, copyable mitigation commands, `.MD`/`.JSON` report downloads, and Verify & Teach form), and Hindsight Memory Inspector (`WORLD FACT`, `EXPERIENCE`, `OBSERVATION`, reflection synthesis, and `based_on` citations).
- **Light & Dark Themes:** Switch between Swiss Industrial Print (light) and Tactical Telemetry CRT (dark) with `localStorage` persistence.
- **Session Triage History & Diff Comparison:** Track runs locally, inspect side-by-side **Memory OFF vs Memory ON** outputs, and reload prior runs.
- **Living Service Runbooks:** Synthesize on-demand runbooks for any preset or custom microservice and copy/download Markdown.
- **Productivity Extras:** Global keyboard shortcuts (`Ctrl+Enter`, `M`, `T`, `1/2/3`, `?`, `Esc`), toast notifications, and runtime health/URL settings modal.

---

## Setup & Running Locally

### 1. Configure Credentials (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and insert your keys:
- **Hindsight Cloud:** Register at `https://ui.hindsight.vectorize.io`, redeem promo code `MEMHACK1218` in **Billing**, create an API key (`HINDSIGHT_API_KEY`), and verify `HINDSIGHT_BASE_URL`.
- **Groq Console:** Create an API key at `https://groq.com/` (`GROQ_API_KEY`).

### 2. Verify Connectivity & Seed Synthetic Data

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python smoke_test.py
python reset_and_seed.py
```

*(Run `python reset_and_seed.py` before judging to wipe any test entries and restore a pristine pre-demo bank state.)*

### 3. Run Backend & Frontend Servers

**Terminal 1 (FastAPI on `:8000`):**
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn main:app --reload --port 8000
```

**Terminal 2 (Next.js on `:3000`):**
```powershell
cd frontend
npm run dev
```

Open `http://localhost:3000`.

---

## 3-Act Demo Walkthrough

1. **Act 1 (`checkout-api` 504 — Memory OFF vs. ON):**
   - Toggle **Memory: OFF** and click **Analyze Incident** on Act 1 (`HTTP_504_REDIS_POOL_EXHAUSTED`) to see generic stateless LLM troubleshooting.
   - Toggle **Memory: ON** and re-run **Analyze Incident** to watch Hindsight recall `prod-redis-01` and `billing-worker v2.14.3`.
2. **Act 2 (Teach & Retain):**
   - Click **+ Pre-fill Act 2 Resolution** in the **Verify & Teach Agent** panel and submit **Verify Fix & Commit to Hindsight**.
3. **Act 3 (`payment-webhook` Lock Timeout — Cross-Service Transfer):**
   - Select **Act 3 (`IDEMPOTENCY_LOCK_TIMEOUT`)** and click **Analyze Incident** with **Memory: ON**.
   - TraceRecall traverses the shared `prod-redis-01` link, blocks the pod-restart dead end, cites the `checkout-api` resolution in the Memory Inspector, and surfaces the `BILLING_BATCH_SIZE=50` + `redis-cli` fix.
