"""Phase 1 connectivity smoke test for Hindsight Cloud and Groq."""

import os

from dotenv import load_dotenv
from groq import Groq
from hindsight_client import Hindsight

from llm_service import parse_triage_json
from memory_service import init_sre_bank

load_dotenv()


def _test_groq_json(groq_client: Groq, model_name: str) -> None:
    kwargs: dict = {
        "model": model_name,
        "messages": [
            {
                "role": "system",
                "content": (
                    "Return JSON with keys: root_cause_hypothesis, confidence, "
                    "do_not_try, recommended_actions, affected_dependencies."
                ),
            },
            {
                "role": "user",
                "content": "Smoke test: checkout-api timed out on prod-redis-01.",
            },
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0,
    }
    if "qwen" in model_name.lower():
        kwargs["reasoning_format"] = "hidden"

    try:
        resp = groq_client.chat.completions.create(**kwargs)
        parsed = parse_triage_json(resp.choices[0].message.content or "")
        print(f"   {model_name} JSON OK -> confidence={parsed.confidence}")
    except Exception as exc:  # noqa: BLE001
        print(f"   {model_name} strict JSON failed ({exc}); retrying without response_format...")
        kwargs.pop("response_format", None)
        kwargs.pop("reasoning_format", None)
        resp = groq_client.chat.completions.create(**kwargs)
        parsed = parse_triage_json(resp.choices[0].message.content or "")
        print(f"   {model_name} fallback parse OK -> confidence={parsed.confidence}")


def main() -> None:
    hs = Hindsight(
        base_url=os.getenv("HINDSIGHT_BASE_URL", "https://api.hindsight.vectorize.io"),
        api_key=os.environ["HINDSIGHT_API_KEY"],
    )
    bank_id = os.getenv("HINDSIGHT_BANK_ID", "prod-sre-bank")

    print("0. Initializing/configuring SRE bank...")
    init_sre_bank(hs)

    print("1. Testing Hindsight retain...")
    hs.retain(
        bank_id=bank_id,
        content="SMOKE TEST: checkout-api depends on prod-redis-01 (maxclients=500).",
        context="Infrastructure topology",
        document_id="smoke-test-doc",
        tags=["service:checkout-api", "type:topology"],
        retain_async=False,
    )

    print("2. Testing Hindsight recall...")
    # hindsight-client 1.3.2 uses max_tokens/budget (no limit kwarg).
    rec = hs.recall(
        bank_id=bank_id,
        query="What does checkout-api depend on?",
        max_tokens=1024,
    )
    print("   Recalled:", [r.text for r in rec.results[:3]])

    print("3. Testing Hindsight reflect...")
    ref = hs.reflect(
        bank_id=bank_id,
        query="What does checkout-api depend on?",
        include_facts=True,
    )
    print("   Reflected:", ref.text)

    groq_client = Groq(api_key=os.environ["GROQ_API_KEY"])
    primary_model = os.getenv("GROQ_PRIMARY_MODEL", "openai/gpt-oss-120b")
    fallback_model = os.getenv("GROQ_FALLBACK_MODEL", "qwen/qwen3-32b")

    print(f"4. Testing Groq plain ({primary_model})...")
    resp = groq_client.chat.completions.create(
        model=primary_model,
        messages=[{"role": "user", "content": "Reply with exactly: GROQ_OK"}],
        temperature=0,
    )
    print("   Groq plain:", resp.choices[0].message.content.strip())

    print("5. Testing Groq JSON parsing on both primary and fallback models...")
    _test_groq_json(groq_client, primary_model)
    _test_groq_json(groq_client, fallback_model)

    print("\nSmoke test passed! Next step: run 'python reset_and_seed.py' to wipe smoke-test data and seed the 12 demo memories.")


if __name__ == "__main__":
    main()
