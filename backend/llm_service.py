"""Groq structured JSON synthesis service with automatic model fallback."""

import json
import os
import re
from typing import Any, Literal, Optional

from dotenv import load_dotenv
from groq import Groq
from pydantic import BaseModel, Field

from schemas import AlertInput, MemoryEvidence

load_dotenv()

PLACEHOLDER_KEY = "your_groq_api_key_here"


class LLMTriageDraft(BaseModel):
    """Strict schema validated against Groq JSON responses."""

    root_cause_hypothesis: str
    confidence: Literal["High", "Medium", "Low"] = "Medium"
    do_not_try: list[str] = Field(default_factory=list)
    recommended_actions: list[str] = Field(default_factory=list)
    affected_dependencies: list[str] = Field(default_factory=list)


def get_models() -> tuple[str, str]:
    """Return configured (primary_model, fallback_model)."""
    primary = os.getenv("GROQ_PRIMARY_MODEL", "openai/gpt-oss-120b")
    fallback = os.getenv("GROQ_FALLBACK_MODEL", "qwen/qwen3-32b")
    return primary, fallback


def is_groq_configured() -> bool:
    """Return True when a non-placeholder GROQ_API_KEY is present."""
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    return bool(api_key and api_key != PLACEHOLDER_KEY)


def get_groq_client() -> Groq:
    """Instantiate a Groq client from environment variables."""
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key or api_key == PLACEHOLDER_KEY:
        raise RuntimeError(
            "GROQ_API_KEY is missing or still set to the placeholder value in backend/.env."
        )
    return Groq(api_key=api_key)


def _normalize_confidence(value: Any) -> Literal["High", "Medium", "Low"]:
    lowered = str(value or "").strip().lower()
    if lowered == "high":
        return "High"
    if lowered == "low":
        return "Low"
    return "Medium"


def _ensure_string_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return [str(value)] if value else []
    return [str(item).strip() for item in value if str(item).strip()]


def parse_triage_json(raw_text: str) -> LLMTriageDraft:
    """Strip reasoning tags/markdown fences if present and validate JSON via Pydantic."""
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.S).strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.S).strip()
    match = re.search(r"\{.*\}", cleaned, flags=re.S)
    if match:
        cleaned = match.group(0)

    data = json.loads(cleaned)
    return LLMTriageDraft(
        root_cause_hypothesis=str(data.get("root_cause_hypothesis", "")).strip()
        or "Insufficient signal to isolate root cause.",
        confidence=_normalize_confidence(data.get("confidence")),
        do_not_try=_ensure_string_list(data.get("do_not_try")),
        recommended_actions=_ensure_string_list(data.get("recommended_actions")),
        affected_dependencies=_ensure_string_list(data.get("affected_dependencies")),
    )


def _build_messages(
    alert: AlertInput,
    recalled_memories: list[MemoryEvidence],
    reflection_text: Optional[str],
    citations: list[str],
) -> list[dict[str, str]]:
    system_prompt = (
        "You are an expert Staff Site Reliability Engineer triaging a live production outage.\n"
        "Respond ONLY with a valid JSON object matching this exact schema:\n"
        "{\n"
        '  "root_cause_hypothesis": "string",\n'
        '  "confidence": "High" | "Medium" | "Low",\n'
        '  "do_not_try": ["string"],\n'
        '  "recommended_actions": ["string"],\n'
        '  "affected_dependencies": ["string"]\n'
        "}\n"
        "Rules:\n"
        "- If historical memory is provided, ground every recommendation in that evidence, "
        "surface past failed debugging dead-ends inside do_not_try, and output exact CLI/config fixes.\n"
        "- If no historical memory is provided (stateless mode), rely strictly on the raw alert "
        "and general troubleshooting best practices; leave do_not_try empty because no prior "
        "failures are known."
    )

    alert_block = (
        f"Incoming Alert:\n"
        f"- Alert ID: {alert.alert_id}\n"
        f"- Service: {alert.service}\n"
        f"- Severity: {alert.severity}\n"
        f"- Error Code: {alert.error_code}\n"
        f"- Timestamp: {alert.timestamp}\n"
        f"- Raw Log: {alert.raw_log}\n"
    )

    if alert.use_memory:
        memories_text = (
            "\n".join(f"- [{m.memory_type.upper()}] {m.text}" for m in recalled_memories)
            or "- None recalled"
        )
        citations_text = "\n".join(f"- {c}" for c in citations) or "- None"
        user_prompt = (
            f"{alert_block}\n"
            f"Hindsight Recalled Memories:\n{memories_text}\n\n"
            f"Hindsight Reflection Synthesis:\n{reflection_text or 'None'}\n\n"
            f"Evidence Citations:\n{citations_text}\n\n"
            "Synthesize the triage diagnosis JSON now."
        )
    else:
        user_prompt = (
            f"{alert_block}\n"
            "Mode: STATELESS (Memory OFF). No historical post-mortems or topology memories are available.\n"
            "Synthesize a standard generic triage diagnosis JSON now."
        )

    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


def _build_attempt_configs(
    primary_model: str,
    fallback_model: str,
) -> list[dict[str, Any]]:
    """Order Groq call attempts from strict JSON mode down to unguided JSON extraction."""
    attempts: list[dict[str, Any]] = []
    for use_json_mode in (True, False):
        for model_name in (primary_model, fallback_model):
            kwargs: dict[str, Any] = {"model": model_name, "temperature": 0.1}
            if use_json_mode:
                kwargs["response_format"] = {"type": "json_object"}
                if "qwen" in model_name.lower():
                    kwargs["reasoning_format"] = "hidden"
            attempts.append(kwargs)
    return attempts


def synthesize_triage(
    alert: AlertInput,
    recalled_memories: list[MemoryEvidence],
    reflection_text: Optional[str],
    citations: list[str],
    client: Optional[Groq] = None,
) -> tuple[LLMTriageDraft, str]:
    """Call Groq with primary model and automatically fallback on API or JSON errors."""
    groq_client = client or get_groq_client()
    primary_model, fallback_model = get_models()
    messages = _build_messages(alert, recalled_memories, reflection_text, citations)

    last_error: Optional[Exception] = None
    for call_kwargs in _build_attempt_configs(primary_model, fallback_model):
        try:
            completion = groq_client.chat.completions.create(
                messages=messages,
                **call_kwargs,
            )
            content = completion.choices[0].message.content or ""
            draft = parse_triage_json(content)
            return draft, str(call_kwargs["model"])
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            continue

    raise RuntimeError(
        f"All Groq synthesis attempts failed ({primary_model}, {fallback_model}): {last_error}"
    )
