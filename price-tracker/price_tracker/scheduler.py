"""Scheduler for automated background rechecking of due price tracker offers."""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .db_adapter import LurkPostgresAdapter


def get_next_1900_cet() -> datetime:
    """Compute next 19:00 Europe/Budapest (CET/CEST) time."""
    try:
        tz = ZoneInfo("Europe/Budapest")
        now = datetime.now(tz)
    except (ZoneInfoNotFoundError, Exception):
        # Fallback for Windows without tzdata: manual CET (UTC+1) / CEST (UTC+2) rule
        # Last Sunday of March to last Sunday of October is CEST (+2), else CET (+1)
        # Simplified: UTC+1 or UTC+2 approximation
        now = datetime.now(timezone.utc) + timedelta(hours=1)
        tz = timezone(timedelta(hours=1))

    target = now.replace(hour=19, minute=0, second=0, microsecond=0)
    if now >= target:
        target += timedelta(days=1)
    return target


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Price Tracker Scheduler")
    parser.add_argument("--run-now", action="store_true", help="Run sync immediately without waiting.")
    parser.add_argument("--once", action="store_true", help="Run once and exit.")
    parser.add_argument("--limit", type=int, default=200, help="Batch limit for due offers sync.")
    return parser


async def main_async(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    adapter = LurkPostgresAdapter()

    print(f"Price Tracker Scheduler started (run_now={args.run_now}, once={args.once})")

    while True:
        if args.run_now or args.once:
            try:
                summary = await adapter.sync_due_offers(limit=args.limit)
                print(f"[{datetime.now(timezone.utc).isoformat()}] Sync completed: {summary}")
            except Exception as exc:
                print(f"[{datetime.now(timezone.utc).isoformat()}] Sync error: {exc}", file=sys.stderr)

            if args.once:
                break
            args.run_now = False

        next_run = get_next_1900_cet()
        now_dt = datetime.now(next_run.tzinfo or timezone.utc)
        sleep_seconds = (next_run - now_dt).total_seconds()
        if sleep_seconds < 0:
            sleep_seconds = 60

        print(f"Next scheduled run at {next_run.isoformat()} (sleeping for {int(sleep_seconds)} seconds)...")
        await asyncio.sleep(sleep_seconds)
        args.run_now = True

    return 0


def main(argv: list[str] | None = None) -> int:
    return asyncio.run(main_async(argv))


if __name__ == "__main__":
    sys.exit(main())
