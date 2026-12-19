"""Reset prod-sre-bank and re-seed clean pre-demo state before judging."""

import time

from memory_service import get_bank_id, get_client
from seed_incidents import seed_all


def reset_and_seed() -> None:
    client = get_client()
    bank_id = get_bank_id()

    print(f"Deleting existing bank '{bank_id}' (if present)...")
    try:
        client.delete_bank(bank_id=bank_id)
        print(f"Deleted '{bank_id}'. Waiting 2s for propagation...")
        time.sleep(2)
    except Exception as exc:  # noqa: BLE001
        print(f"Note: delete_bank returned ({exc}); continuing with clean init.")

    seed_all(retain_async=False)


if __name__ == "__main__":
    reset_and_seed()
