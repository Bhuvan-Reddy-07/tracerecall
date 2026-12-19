"""Unit and API contract tests for TraceRecall backend (runs offline without live API keys)."""

from types import SimpleNamespace
from fastapi.testclient import TestClient

import llm_service
import main
import memory_service
from seed_incidents import build_seed_records


client = TestClient(main.app)


def test_health_and_presets():
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["bank_id"] == "prod-sre-bank"
    assert body["primary_model"] == "openai/gpt-oss-120b"
    assert body["fallback_model"] == "qwen/qwen3-32b"

    presets_res = client.get("/api/alerts/presets")
    assert presets_res.status_code == 200
    presets = presets_res.json()
    assert len(presets) == 4
    assert presets[0]["service"] == "checkout-api"
    assert presets[1]["service"] == "payment-webhook"


def test_seed_dataset_structure():
    records = build_seed_records()
    assert len(records) == 12
    doc_ids = {r["document_id"] for r in records}
    for i in range(1041, 1049):
        assert f"INC-{i}" in doc_ids
    # Ensure Act 1/2 checkout-api 504 resolution is NOT pre-seeded
    joined = " ".join(r["content"] for r in records)
    assert "CLIENT KILL TYPE normal" not in joined


def test_memory_service_sdk_mapping(monkeypatch):
    captured = {}

    class FakeHS:
        def recall(self, **kwargs):
            captured["recall_kwargs"] = kwargs
            return SimpleNamespace(
                results=[
                    SimpleNamespace(
                        id="m1",
                        type="world",
                        text="checkout-api and payment-webhook share prod-redis-01",
                        scores=SimpleNamespace(final=0.94),
                    ),
                    SimpleNamespace(
                        id="m2",
                        type="experience",
                        text="Restarting billing-worker pods delayed recovery",
                        scores=SimpleNamespace(final=0.88),
                    ),
                ]
            )

        def reflect(self, **kwargs):
            captured["reflect_kwargs"] = kwargs
            return SimpleNamespace(
                text="Shared Redis saturation caused by billing-worker batch.",
                based_on=SimpleNamespace(
                    memories=[
                        SimpleNamespace(type="world", text="checkout-api shares prod-redis-01"),
                    ],
                    mental_models=[],
                    directives=[],
                ),
            )

        def retain(self, **kwargs):
            captured["retain_kwargs"] = kwargs
            return SimpleNamespace(success=True)

    fake = FakeHS()
    recalled = memory_service.recall_context("checkout-api", "504", "Redis timeout", client=fake)
    assert "limit" not in captured["recall_kwargs"]
    assert len(recalled) == 2
    assert recalled[0].memory_type == "world_fact"
    assert recalled[0].score == 0.94

    ref_text, citations = memory_service.reflect_incident("checkout-api", "504", "Redis timeout", client=fake)
    assert "Shared Redis" in ref_text
    assert citations == ["[WORLD_FACT] checkout-api shares prod-redis-01"]


def test_groq_fallback_and_think_tag_stripping(monkeypatch):
    calls = []

    class FakeCompletions:
        def create(self, **kwargs):
            calls.append(kwargs["model"])
            if kwargs["model"] == "openai/gpt-oss-120b":
                raise RuntimeError("Simulated primary rate limit")
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=(
                                "<think>internal reasoning</think>\n"
                                '{"root_cause_hypothesis":"Redis pool exhausted by billing-worker",'
                                '"confidence":"High",'
                                '"do_not_try":["Restart checkout-api pods"],'
                                '"recommended_actions":["Set BILLING_BATCH_SIZE=50"],'
                                '"affected_dependencies":["prod-redis-01"]}'
                            )
                        )
                    )
                ]
            )

    fake_groq = SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))
    monkeypatch.setattr(llm_service, "get_groq_client", lambda: fake_groq)
    monkeypatch.setattr(
        memory_service,
        "recall_context",
        lambda **kwargs: [
            memory_service.MemoryEvidence(
                id="m1", memory_type="world_fact", text="Shared prod-redis-01", score=0.95
            )
        ],
    )
    monkeypatch.setattr(
        memory_service,
        "reflect_incident",
        lambda **kwargs: ("Reflection text", ["[WORLD_FACT] Shared prod-redis-01"]),
    )

    res = client.post(
        "/api/alerts/triage",
        json={
            "alert_id": "ALT-1",
            "service": "checkout-api",
            "severity": "SEV-1",
            "error_code": "HTTP_504_REDIS_POOL_EXHAUSTED",
            "timestamp": "2026-12-18T00:07:14Z",
            "raw_log": "Redis maxclients 500/500",
            "use_memory": True,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert calls == ["openai/gpt-oss-120b", "qwen/qwen3-32b"]
    assert data["model_used"] == "qwen/qwen3-32b"
    assert data["confidence"] == "High"
    assert data["do_not_try"] == ["Restart checkout-api pods"]
    assert data["citations"] == ["[WORLD_FACT] Shared prod-redis-01"]


def test_groq_json_validate_failed_falls_back_without_response_format(monkeypatch):
    seen_calls = []

    class FakeCompletions:
        def create(self, **kwargs):
            seen_calls.append(
                {
                    "model": kwargs["model"],
                    "has_response_format": "response_format" in kwargs,
                    "reasoning_format": kwargs.get("reasoning_format"),
                }
            )
            if "response_format" in kwargs:
                raise RuntimeError("400 json_validate_failed")
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=(
                                "<think>reasoning</think>"
                                '{"root_cause_hypothesis":"Fallback unguided JSON worked",'
                                '"confidence":"Medium",'
                                '"do_not_try":[],'
                                '"recommended_actions":["Throttle batch"],'
                                '"affected_dependencies":["prod-redis-01"]}'
                            )
                        )
                    )
                ]
            )

    fake_groq = SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))
    alert = llm_service.AlertInput(
        alert_id="ALT-2",
        service="checkout-api",
        severity="SEV-1",
        error_code="504",
        timestamp="2026-12-18T00:00:00Z",
        raw_log="Timeout",
        use_memory=False,
    )
    draft, used_model = llm_service.synthesize_triage(
        alert=alert,
        recalled_memories=[],
        reflection_text=None,
        citations=[],
        client=fake_groq,
    )
    assert used_model == "openai/gpt-oss-120b"
    assert draft.root_cause_hypothesis == "Fallback unguided JSON worked"
    assert seen_calls == [
        {"model": "openai/gpt-oss-120b", "has_response_format": True, "reasoning_format": None},
        {"model": "qwen/qwen3-32b", "has_response_format": True, "reasoning_format": "hidden"},
        {"model": "openai/gpt-oss-120b", "has_response_format": False, "reasoning_format": None},
    ]


def test_stateless_triage_skips_hindsight(monkeypatch):
    def fail_if_called(**kwargs):
        raise AssertionError("Hindsight should not be called when use_memory=False")

    monkeypatch.setattr(memory_service, "recall_context", fail_if_called)
    monkeypatch.setattr(memory_service, "reflect_incident", fail_if_called)

    class FakeCompletions:
        def create(self, **kwargs):
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=(
                                '{"root_cause_hypothesis":"Generic upstream timeout",'
                                '"confidence":"Low",'
                                '"do_not_try":[],'
                                '"recommended_actions":["Check network latency","Restart pods"],'
                                '"affected_dependencies":["checkout-api"]}'
                            )
                        )
                    )
                ]
            )

    monkeypatch.setattr(
        llm_service,
        "get_groq_client",
        lambda: SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions())),
    )

    res = client.post(
        "/api/alerts/triage",
        json={
            "alert_id": "ALT-1",
            "service": "checkout-api",
            "severity": "SEV-1",
            "error_code": "HTTP_504_REDIS_POOL_EXHAUSTED",
            "timestamp": "2026-12-18T00:07:14Z",
            "raw_log": "Redis maxclients 500/500",
            "use_memory": False,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["memory_used"] is False
    assert data["recalled_memories"] == []
    assert data["hindsight_reflection"] is None


def test_resolve_and_runbook_endpoints(monkeypatch):
    retained = {}

    def fake_retain(payload):
        retained["payload"] = payload
        return SimpleNamespace(success=True)

    monkeypatch.setattr(memory_service, "retain_verified_postmortem", fake_retain)
    monkeypatch.setattr(
        memory_service,
        "get_living_runbook",
        lambda service: (f"# Runbook for {service}\n- Throttle billing batch size to 50.", ["[EXPERIENCE] INC-1047"]),
    )

    res_resolve = client.post(
        "/api/alerts/resolve",
        json={
            "incident_id": "INC-2026-001",
            "service": "checkout-api",
            "error_code": "HTTP_504_REDIS_POOL_EXHAUSTED",
            "root_cause": "billing-worker cron exhausted prod-redis-01",
            "dead_ends": ["Restarting checkout-api pods"],
            "verified_fix": "Set BILLING_BATCH_SIZE=50",
            "engineer": "On-Call SRE",
        },
    )
    assert res_resolve.status_code == 200
    assert res_resolve.json()["status"] == "learned"
    assert retained["payload"].service == "checkout-api"

    res_rb = client.get("/api/runbooks/checkout-api")
    assert res_rb.status_code == 200
    assert "Throttle billing batch size" in res_rb.json()["runbook_markdown"]
