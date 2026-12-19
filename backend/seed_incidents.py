"""Seed 4 World Facts and 8 historical incidents (INC-1041..INC-1048) into Hindsight."""

import argparse
from datetime import datetime, timedelta, timezone
from typing import Any

from memory_service import get_bank_id, get_client, init_sre_bank


def _iso_days_ago(days: int, hour: int = 12, minute: int = 0) -> str:
    dt = datetime.now(timezone.utc) - timedelta(days=days)
    return dt.replace(hour=hour, minute=minute, second=0, microsecond=0).isoformat()


def build_seed_records() -> list[dict[str, Any]]:
    """Return 12 structured SRE memories: 4 topology facts + 8 historical incidents.

    Deliberately excludes the Act 1/2 checkout-api 504 <-> BILLING_BATCH_SIZE=50
    resolution so it can be demonstrated live during judging.
    """
    return [
        # --- 4 World Facts (Infrastructure Topology & Recent Deploys) ---
        {
            "document_id": "topo-shared-redis-01",
            "context": "Infrastructure topology",
            "timestamp": _iso_days_ago(60, 9, 0),
            "tags": ["service:checkout-api", "service:payment-webhook", "env:prod", "type:world_fact"],
            "content": (
                "Architecture Fact: checkout-api (Node.js) and payment-webhook (Python) both share "
                "Redis cluster prod-redis-01 (10.24.8.12:6379, maxclients=500, timeout=3000ms) "
                "for distributed session locks and Stripe idempotency keys."
            ),
        },
        {
            "document_id": "topo-billing-cron",
            "context": "Infrastructure topology",
            "timestamp": _iso_days_ago(55, 9, 0),
            "tags": ["service:billing-worker", "env:prod", "type:world_fact"],
            "content": (
                "Architecture Fact: billing-worker executes a nightly invoice reconciliation batch cron "
                "every day at 00:00 UTC that reads rows from pg-primary-01 and acquires per-invoice "
                "lock tokens on prod-redis-01."
            ),
        },
        {
            "document_id": "topo-auth-redis-02",
            "context": "Infrastructure topology",
            "timestamp": _iso_days_ago(50, 9, 0),
            "tags": ["service:auth-gateway", "env:prod", "type:world_fact"],
            "content": (
                "Architecture Fact: auth-gateway verifies JWT tokens using an internal JWKS cache "
                "hosted on prod-redis-02, completely isolated from prod-redis-01."
            ),
        },
        {
            "document_id": "deploy-billing-v2-14-3",
            "context": "Recent deployment changelog",
            "timestamp": _iso_days_ago(4, 16, 30),
            "tags": ["service:billing-worker", "env:prod", "type:world_fact"],
            "content": (
                "Deployment Fact: Release v2.14.3 on billing-worker (deployed 4 days ago, commit 8f4c21a) "
                "raised BILLING_BATCH_SIZE from 50 to 400 and increased worker concurrency from 10 to 40."
            ),
        },
        # --- 8 Historical Incidents (INC-1041 through INC-1048) ---
        {
            "document_id": "INC-1041",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(58, 14, 22),
            "tags": ["service:billing-worker", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1041 on billing-worker (PG_CONNECTION_SATURATION). "
                "Root cause: Unbounded connection pool per Celery fork exhausted pg-primary-01 max_connections=200. "
                "Failed attempts to avoid: Increasing statement_timeout in PgBouncer only queued more blocked workers. "
                "Verified fix: Set SQLALCHEMY_POOL_SIZE=5 and route batch reads through pg-replica-01."
            ),
        },
        {
            "document_id": "INC-1042",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(49, 3, 15),
            "tags": ["service:auth-gateway", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1042 on auth-gateway (JWKS_TLS_HANDSHAKE_ERR). "
                "Root cause: Internal IdP rotated its leaf certificate without updating the mounted CA bundle "
                "in auth-gateway deployment. "
                "Failed attempts to avoid: Flushing prod-redis-02 JWKS cache caused 100% login failures immediately. "
                "Verified fix: Rollout updated ca-certificates Secret via 'kubectl rollout restart deploy/auth-gateway' "
                "after verifying chain with openssl s_client."
            ),
        },
        {
            "document_id": "INC-1043",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(41, 18, 40),
            "tags": ["service:checkout-api", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1043 on checkout-api (FEATURE_FLAG_TAX_CALC_500). "
                "Root cause: Stale feature flag 'enable_v3_tax_engine' pointed to an unindexed Postgres query. "
                "Failed attempts to avoid: Scaling checkout-api HPA from 6 to 24 pods amplified DB CPU to 99%. "
                "Verified fix: Toggle flag 'enable_v3_tax_engine=false' in LaunchDarkly and clear flag cache."
            ),
        },
        {
            "document_id": "INC-1044",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(33, 11, 5),
            "tags": ["service:payment-webhook", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1044 on payment-webhook (STRIPE_SIGNATURE_SKEW_400). "
                "Root cause: NTP drift (>320s) on two worker nodes caused Stripe webhook signature validation failures. "
                "Failed attempts to avoid: Rotating STRIPE_WEBHOOK_SECRET broke healthy nodes as well. "
                "Verified fix: Force chronyd resync ('chronyc makestep') on affected Kubernetes nodes."
            ),
        },
        {
            "document_id": "INC-1045",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(25, 0, 19),
            "tags": ["service:billing-worker", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1045 on billing-worker (PG_DEADLOCK_DETECTED). "
                "Root cause: Concurrent invoice reconciliation workers updated parent account_balances rows in "
                "inconsistent order during high concurrency. "
                "Failed attempts to avoid: Retrying immediately without jitter intensified lock contention. "
                "Verified fix: Sort invoice batch IDs deterministically before UPDATE and cap worker concurrency <= 12."
            ),
        },
        {
            "document_id": "INC-1046",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(18, 21, 50),
            "tags": ["service:checkout-api", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1046 on checkout-api (UPSTREAM_INVENTORY_GRPC_DEADLINE). "
                "Root cause: gRPC keepalive pings mismatched inventory-svc ALB idle timeout causing half-open sockets. "
                "Failed attempts to avoid: Raising client deadline from 2s to 10s simply held Node event-loop handles. "
                "Verified fix: Set GRPC_KEEPALIVE_TIME_MS=30000 and enable retry with exponential backoff."
            ),
        },
        {
            "document_id": "INC-1047",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(11, 0, 14),
            "tags": ["service:billing-worker", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1047 on billing-worker (REDIS_CLIENT_SPIKE_WARN). "
                "Root cause: Nightly 00:00 UTC reconciliation burst opened 310 persistent Redis sockets on prod-redis-01 "
                "without closing idle pipelined connections until job exit. "
                "Failed attempts to avoid: Restarting billing-worker pods mid-batch left orphaned Redis lock connections "
                "hanging until tcp-keepalive expiry and delayed recovery by 10 minutes. "
                "Verified fix: Ensure Redis client pool uses max_connections=25 and idle timeout=15s."
            ),
        },
        {
            "document_id": "INC-1048",
            "context": "Historical incident post-mortem",
            "timestamp": _iso_days_ago(6, 15, 10),
            "tags": ["service:payment-webhook", "env:prod", "outcome:verified_fix"],
            "content": (
                "Incident INC-1048 on payment-webhook (DLQ_REPLAY_THROTTLE). "
                "Root cause: Replaying 12,000 SQS dead-letter events simultaneously overwhelmed pg-primary-01 write IOPS. "
                "Failed attempts to avoid: Scaling webhook consumers to 30 pods triggered RDS write queue spikes. "
                "Verified fix: Throttle SQS replay worker rate to 50 msgs/sec using 'WEBHOOK_REPLAY_RPS=50'."
            ),
        },
    ]


def seed_all(retain_async: bool = False) -> int:
    """Initialize prod-sre-bank and retain all 12 synthetic topology & incident records."""
    client = get_client()
    bank_id = get_bank_id()
    print(f"Initializing bank '{bank_id}'...")
    init_sre_bank(client)

    records = build_seed_records()
    for idx, rec in enumerate(records, start=1):
        print(f"[{idx}/{len(records)}] Retaining {rec['document_id']}...")
        client.retain(
            bank_id=bank_id,
            content=rec["content"],
            context=rec["context"],
            document_id=rec["document_id"],
            timestamp=rec["timestamp"],
            tags=rec["tags"],
            retain_async=retain_async,
        )

    print(f"Done. Seeded {len(records)} records into '{bank_id}'.")
    return len(records)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed synthetic SRE memories into Hindsight.")
    parser.add_argument(
        "--async-mode",
        action="store_true",
        help="Use retain_async=True instead of synchronous indexing.",
    )
    args = parser.parse_args()
    seed_all(retain_async=args.async_mode)
