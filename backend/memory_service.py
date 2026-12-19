"""Hindsight Cloud memory service wrapper for TraceRecall."""

from datetime import datetime, timezone
import os
import time
from typing import Any, Optional

from dotenv import load_dotenv
from hindsight_client import Hindsight

from schemas import MemoryEvidence, ResolutionInput

load_dotenv()

PLACEHOLDER_KEY = "your_hindsight_cloud_api_key_here"

RETAIN_MISSION = (
    "Extract microservice names, exact error codes, infrastructure dependencies and limits, "
    "root causes, failed troubleshooting dead-ends, and verified CLI/config fixes."
)
REFLECT_MISSION = (
    "Act as a Staff SRE. Diagnose production incidents using ONLY cited historical evidence, "
    "past failed attempts, and system topology. Explicitly flag what NOT to try if a past attempt failed."
)


def get_bank_id() -> str:
    """Return the configured Hindsight memory bank ID."""
    return os.getenv("HINDSIGHT_BANK_ID", "prod-sre-bank")


def get_base_url() -> str:
    """Return the configured Hindsight API base URL."""
    return os.getenv("HINDSIGHT_BASE_URL", "https://api.hindsight.vectorize.io")


def is_hindsight_configured() -> bool:
    """Return True when a non-placeholder HINDSIGHT_API_KEY is set."""
    api_key = os.getenv("HINDSIGHT_API_KEY", "").strip()
    return bool(api_key and api_key != PLACEHOLDER_KEY)


def get_client() -> Hindsight:
    """Instantiate a Hindsight client from environment variables."""
    api_key = os.getenv("HINDSIGHT_API_KEY", "").strip()
    if not api_key or api_key == PLACEHOLDER_KEY:
        raise RuntimeError(
            "HINDSIGHT_API_KEY is missing or still set to the placeholder value in backend/.env."
        )
    return Hindsight(base_url=get_base_url(), api_key=api_key)


def normalize_memory_type(raw_type: Optional[str]) -> str:
    """Map Hindsight memory tier labels onto TraceRecall UI categories."""
    if not raw_type:
        return "unknown"
    lowered = raw_type.strip().lower()
    if lowered in ("world", "world_fact", "fact"):
        return "world_fact"
    if lowered in ("experience", "bank", "opinion"):
        return "experience"
    if lowered in ("observation", "mental_model"):
        return "observation"
    return "unknown"


def extract_score(item: Any) -> Optional[float]:
    """Extract numeric ranking score from Hindsight RecallResult.scores.final."""
    scores = getattr(item, "scores", None)
    if scores is not None:
        final_score = getattr(scores, "final", None)
        if final_score is not None:
            return float(final_score)
    legacy_score = getattr(item, "score", None)
    return float(legacy_score) if legacy_score is not None else None


def extract_citations(based_on: Any) -> list[str]:
    """Flatten ReflectResponse.based_on into concise, deduplicated citation strings."""
    if not based_on:
        return []

    citations: list[str] = []
    seen: set[str] = set()

    def _add(entry: str) -> None:
        cleaned = " ".join(entry.split())
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            citations.append(cleaned)

    if isinstance(based_on, list):
        for item in based_on:
            text = getattr(item, "text", None) or str(item)
            _add(text)
        return citations

    for mem in getattr(based_on, "memories", None) or []:
        m_type = normalize_memory_type(getattr(mem, "type", None)).upper()
        text = getattr(mem, "text", str(mem))
        _add(f"[{m_type}] {text}")

    for mm in getattr(based_on, "mental_models", None) or []:
        text = getattr(mm, "text", str(mm))
        _add(f"[MENTAL MODEL] {text}")

    for directive in getattr(based_on, "directives", None) or []:
        name = getattr(directive, "name", "Directive")
        content = getattr(directive, "content", str(directive))
        _add(f"[DIRECTIVE: {name}] {content}")

    return citations


def init_sre_bank(client: Optional[Hindsight] = None) -> None:
    """Create and configure prod-sre-bank with high skepticism and SRE missions."""
    hs = client or get_client()
    bank_id = get_bank_id()
    hs.create_bank(
        bank_id=bank_id,
        name="TraceRecall Production SRE Bank",
        disposition_skepticism=4,
        disposition_literalism=4,
        disposition_empathy=2,
        enable_observations=True,
        retain_mission=RETAIN_MISSION,
        reflect_mission=REFLECT_MISSION,
    )
    hs.update_bank_config(
        bank_id=bank_id,
        disposition_skepticism=4,
        disposition_literalism=4,
        disposition_empathy=2,
        enable_observations=True,
        retain_mission=RETAIN_MISSION,
        reflect_mission=REFLECT_MISSION,
    )


def recall_context(
    service: str,
    error_code: str,
    raw_log: str,
    limit: int = 8,
    client: Optional[Hindsight] = None,
) -> list[MemoryEvidence]:
    """Run TEMPR 4-way recall for an incoming alert."""
    hs = client or get_client()
    query = f"Service: {service}. Error code: {error_code}. Log details: {raw_log}"
    # hindsight-client 1.3.2 recall() controls size via max_tokens/budget (no limit kwarg).
    recalled = hs.recall(
        bank_id=get_bank_id(),
        query=query,
        budget="mid",
        max_tokens=2048,
    )
    items = (getattr(recalled, "results", None) or [])[:limit]
    return [
        MemoryEvidence(
            id=str(getattr(item, "id", f"mem-{idx}")),
            memory_type=normalize_memory_type(getattr(item, "type", None)),
            text=str(getattr(item, "text", str(item))),
            score=extract_score(item),
        )
        for idx, item in enumerate(items)
    ]


def reflect_incident(
    service: str,
    error_code: str,
    raw_log: str,
    client: Optional[Hindsight] = None,
) -> tuple[str, list[str]]:
    """Run Hindsight reflect() to synthesize dependencies, dead-ends, and past fixes."""
    hs = client or get_client()
    prompt = (
        f"A production alert fired on {service} with {error_code}: {raw_log}. "
        "Identify: (1) shared infrastructure dependencies and blast radius, "
        "(2) exact failed troubleshooting attempts from prior outages to skip, and "
        "(3) exact CLI or configuration fixes that resolved past outages."
    )
    reflection = hs.reflect(
        bank_id=get_bank_id(),
        query=prompt,
        budget="mid",
        include_facts=True,
    )
    text = str(getattr(reflection, "text", "") or "").strip()
    citations = extract_citations(getattr(reflection, "based_on", None))
    return text, citations


def retain_verified_postmortem(
    payload: ResolutionInput,
    client: Optional[Hindsight] = None,
    settle_seconds: float = 2.0,
) -> Any:
    """Persist a human-verified post-mortem synchronously so subsequent alerts recall it immediately."""
    hs = client or get_client()
    dead_end_text = "; ".join(payload.dead_ends) if payload.dead_ends else "None reported"
    content = (
        f"Verified Incident {payload.incident_id} on {payload.service} ({payload.error_code}). "
        f"Root cause: {payload.root_cause} "
        f"Failed attempts to avoid (DO NOT TRY): {dead_end_text}. "
        f"Verified fix that resolved the outage: {payload.verified_fix} "
        f"Verified by: {payload.engineer}."
    )
    result = hs.retain(
        bank_id=get_bank_id(),
        content=content,
        context=f"Verified post-mortem for {payload.service}",
        timestamp=datetime.now(timezone.utc).isoformat(),
        tags=[f"service:{payload.service}", "env:prod", "outcome:verified_fix"],
        retain_async=False,
    )
    # Give Hindsight entity/observation linking a brief window to settle before Act 3 queries.
    if settle_seconds > 0:
        time.sleep(settle_seconds)
    return result


def get_living_runbook(
    service: str,
    client: Optional[Hindsight] = None,
) -> tuple[str, list[str]]:
    """Synthesize a living operational runbook for a specific microservice."""
    hs = client or get_client()
    query = (
        f"Generate a concise operational runbook for {service}: "
        "known failure modes, shared infrastructure dependencies, what NOT to do (past dead-ends), "
        "and verified mitigation commands."
    )
    reflection = hs.reflect(
        bank_id=get_bank_id(),
        query=query,
        budget="mid",
        include_facts=True,
    )
    text = str(getattr(reflection, "text", "") or "").strip()
    citations = extract_citations(getattr(reflection, "based_on", None))
    return text, citations
