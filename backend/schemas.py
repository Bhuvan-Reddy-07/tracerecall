"""Pydantic data contracts for the TraceRecall Incident Response API."""

from typing import Literal, Optional
from pydantic import BaseModel, Field


class AlertInput(BaseModel):
    """Incoming alert payload sent to the triage endpoint."""

    alert_id: str
    service: str
    severity: Literal["SEV-1", "SEV-2", "SEV-3"]
    error_code: str
    timestamp: str
    raw_log: str
    use_memory: bool = True


class AlertPreset(AlertInput):
    """Pre-built demo alert displayed in the War Room left pane."""

    title: str
    act_badge: Optional[str] = None
    summary: str


class MemoryEvidence(BaseModel):
    """Single memory item retrieved from Hindsight TEMPR recall."""

    id: str
    memory_type: str = Field(
        default="unknown",
        description="Normalized memory tier: world_fact, experience, observation, or unknown",
    )
    text: str
    score: Optional[float] = None


class TriageOutput(BaseModel):
    """Structured triage diagnosis returned to the War Room center and inspector panes."""

    root_cause_hypothesis: str
    confidence: Literal["High", "Medium", "Low"]
    do_not_try: list[str] = Field(default_factory=list)
    recommended_actions: list[str] = Field(default_factory=list)
    affected_dependencies: list[str] = Field(default_factory=list)
    memory_used: bool
    hindsight_reflection: Optional[str] = None
    recalled_memories: list[MemoryEvidence] = Field(default_factory=list)
    citations: list[str] = Field(default_factory=list)
    latency_ms: int
    model_used: Optional[str] = None


class ResolutionInput(BaseModel):
    """Human-verified incident resolution committed back to Hindsight."""

    incident_id: str
    service: str
    error_code: str
    root_cause: str
    dead_ends: list[str] = Field(default_factory=list)
    verified_fix: str
    engineer: str


class ResolutionResponse(BaseModel):
    """Confirmation payload after retaining a verified post-mortem."""

    status: str
    message: str


class RunbookResponse(BaseModel):
    """Auto-synthesized living operational runbook for a microservice."""

    service: str
    runbook_markdown: str
    citations: list[str] = Field(default_factory=list)
    latency_ms: int


class HealthResponse(BaseModel):
    """Health check metadata reporting active bank and Groq models."""

    status: str
    bank_id: str
    hindsight_base_url: str
    hindsight_configured: bool
    groq_configured: bool
    primary_model: str
    fallback_model: str
