"""Storage adapters for check history and Phase 2 Lurk PostgreSQL integration.

This module intentionally performs NO database connection on import and does NOT
import ``psycopg`` at top level.

Lurk PostgreSQL Schema Mapping (from ``apps/web/src/server/db/schema.ts`` and
``apps/web/src/server/live/store.ts``):

- ``offers``:
    ``id, title, brand, model, gtin, category, capabilities, specs, retailer,
    url, condition, source, image_url, notes, canonical_url, variant``
- ``tracked_offers``:
    ``id, mission_id, offer_id, role, match_confidence, status, last_checked_at,
    next_check_at, fail_count, last_error, etag, last_modified, claimed_until,
    created_at``
- ``price_observations``:
    ``id, offer_id, price, shipping, in_stock, observed_at, source, seq``

Key Lurk persistence rules:
1. Only insert into ``price_observations`` when ``price is not None`` AND
   (``price``, ``shipping``, or ``in_stock`` changed compared to the latest row
   for that ``offer_id``, OR the latest observation is >= 24 hours old).
2. A failed check increments ``tracked_offers.fail_count`` and updates
   ``tracked_offers.status``: ``'stale'`` after 1 failure, ``'broken'`` after 5
   consecutive failures. A successful check resets ``fail_count = 0``,
   ``last_error = NULL``, and ``status = 'ok'``.
"""

from __future__ import annotations

import asyncio
import json
import os
import random
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Protocol, runtime_checkable
import httpx

from .models import PriceCheckResult
from .config import get_setting
from .engine import check_url

OBSERVATION_REFRESH_HOURS = 24
RECHECK_HOURS = 20
STALE_AFTER_FAILS = 1
BROKEN_AFTER_FAILS = 5


@dataclass(slots=True)
class DueOffer:
    """A tracked offer ready for rechecking."""

    tracked_offer_id: str
    offer_id: str
    mission_id: str
    url: str
    canonical_url: str | None = None
    etag: str | None = None
    last_modified: str | None = None
    fail_count: int = 0
    status: str = "ok"
    title: str | None = None


@runtime_checkable
class StorageBackend(Protocol):
    """Protocol implemented by local history and PostgreSQL persistence backends."""

    def load_due_offers(self, limit: int = 50) -> list[DueOffer]:
        """Return up to ``limit`` offers whose ``next_check_at`` is due."""
        ...

    def save_check_result(
        self,
        offer_id: str,
        result: PriceCheckResult,
        *,
        tracked_offer_id: str | None = None,
        source: str = "live",
    ) -> dict[str, Any]:
        """Persist a check result and return metadata about what was written."""
        ...


class JsonlHistoryStore:
    """Append-only JSONL history store for standalone runs (no database required)."""

    def __init__(self, path: str | Path = "data/checks.jsonl") -> None:
        self.path = Path(path)

    def load_due_offers(self, limit: int = 50) -> list[DueOffer]:
        """Standalone JSONL store does not manage a scheduled offer queue."""
        _ = limit
        return []

    def save_check_result(
        self,
        offer_id: str,
        result: PriceCheckResult,
        *,
        tracked_offer_id: str | None = None,
        source: str = "live",
    ) -> dict[str, Any]:
        """Append check result as a JSON line."""
        _ = tracked_offer_id
        self.path.parent.mkdir(parents=True, exist_ok=True)
        record = {
            "offer_id": offer_id,
            "source": source,
            "result": result.model_dump(mode="json"),
        }
        with self.path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
        return {"written": True, "changed": True, "next_check_at": None}


class LurkPostgresAdapter:
    """PostgreSQL storage adapter mapping to Lurk schema tables."""

    SQL_LOAD_DUE_OFFERS = """
        SELECT
            t.id AS tracked_offer_id,
            t.offer_id,
            t.mission_id,
            o.url,
            o.canonical_url,
            t.etag,
            t.last_modified,
            t.fail_count,
            t.status,
            o.title
        FROM tracked_offers t
        JOIN offers o ON t.offer_id = o.id
        JOIN missions m ON t.mission_id = m.id
        WHERE m.state IN ('active', 'needs_input')
          AND t.tracking = true
          AND (t.next_check_at IS NULL OR t.next_check_at <= %(now_iso)s)
          AND (t.claimed_until IS NULL OR t.claimed_until <= %(now_iso)s)
        ORDER BY t.next_check_at ASC NULLS FIRST
        LIMIT %(limit)s
    """

    SQL_LATEST_OBSERVATION = """
        SELECT id, price, shipping, in_stock, observed_at, seq
        FROM price_observations
        WHERE offer_id = %(offer_id)s
        ORDER BY observed_at DESC, seq DESC
        LIMIT 1
    """

    SQL_INSERT_OBSERVATION = """
        INSERT INTO price_observations (
            id, offer_id, price, shipping, in_stock, observed_at, source, seq
        )
        VALUES (
            %(id)s,
            %(offer_id)s,
            %(price)s,
            %(shipping)s,
            %(in_stock)s,
            %(observed_at)s,
            %(source)s,
            (SELECT COALESCE(MAX(seq), 0) + 1 FROM price_observations WHERE offer_id = %(offer_id)s)
        )
    """

    SQL_MARK_TRACKED_OK = """
        UPDATE tracked_offers
        SET
            status = 'ok',
            fail_count = 0,
            last_error = NULL,
            last_checked_at = %(checked_at)s,
            next_check_at = %(next_check_at)s,
            etag = COALESCE(%(etag)s, etag),
            last_modified = COALESCE(%(last_modified)s, last_modified),
            claimed_until = NULL
        WHERE id = %(tracked_offer_id)s
    """

    SQL_MARK_TRACKED_FAILED = """
        UPDATE tracked_offers
        SET
            fail_count = fail_count + 1,
            status = CASE
                WHEN fail_count + 1 >= 5 THEN 'broken'
                ELSE 'stale'
            END,
            last_error = %(last_error)s,
            last_checked_at = %(checked_at)s,
            next_check_at = %(next_check_at)s,
            claimed_until = NULL
        WHERE id = %(tracked_offer_id)s
        RETURNING fail_count, status
    """

    def __init__(self, database_url: str | None = None) -> None:
        raw_url = database_url if database_url is not None else get_setting("DATABASE_URL")
        self.database_url = raw_url

    def _require_database_url(self) -> str:
        if not self.database_url:
            raise NotImplementedError(
                "DATABASE_URL is not set. LurkPostgresAdapter requires a PostgreSQL DATABASE_URL."
            )
        return self.database_url

    def _connect(self):
        dsn = self._require_database_url()
        # Check if Neon HTTP endpoint or standard psycopg DSN
        from urllib.parse import urlparse
        parsed = urlparse(dsn)
        if parsed.scheme in ("https", "http") or "neon.tech" in dsn:
            return _NeonHttpClient(dsn)

        try:
            import psycopg  # type: ignore[import-not-found]
        except ImportError as exc:
            raise NotImplementedError(
                "psycopg is not installed; install psycopg[binary] to enable LurkPostgresAdapter."
            ) from exc
        return psycopg.connect(dsn)

    @staticmethod
    def next_check_at(now: datetime | None = None) -> str:
        """Compute next_check_at = now + RECHECK_HOURS +/- 30 minutes jitter."""
        base = now or datetime.now(timezone.utc)
        jitter_seconds = random.uniform(-30 * 60, 30 * 60)
        return (base + timedelta(hours=RECHECK_HOURS, seconds=jitter_seconds)).isoformat()

    @staticmethod
    def status_for_fail_count(fail_count: int) -> str:
        if fail_count >= BROKEN_AFTER_FAILS:
            return "broken"
        if fail_count >= STALE_AFTER_FAILS:
            return "stale"
        return "ok"

    @staticmethod
    def extract_integer_price(result: PriceCheckResult) -> int | None:
        if result.price_int is not None:
            return result.price_int
        if result.price is not None:
            return round(result.price)
        return None

    @staticmethod
    def extract_integer_shipping(result: PriceCheckResult) -> int | None:
        if result.shipping is None:
            return None
        return round(result.shipping)

    @staticmethod
    def should_record_observation(
        *,
        price: int | None,
        shipping: int | None,
        in_stock: bool | None,
        last_observation: dict[str, Any] | None,
        now: datetime | None = None,
    ) -> tuple[bool, bool]:
        if price is None:
            return False, False
        if last_observation is None:
            return True, True

        changed = (
            last_observation.get("price") != price
            or last_observation.get("shipping") != shipping
            or last_observation.get("in_stock") != in_stock
        )
        observed_at_raw = last_observation.get("observed_at")
        is_old = True
        if observed_at_raw:
            try:
                prev_dt = datetime.fromisoformat(str(observed_at_raw).replace("Z", "+00:00"))
                cur_dt = now or datetime.now(timezone.utc)
                is_old = (cur_dt - prev_dt) >= timedelta(hours=OBSERVATION_REFRESH_HOURS)
            except ValueError:
                is_old = True

        return (changed or is_old), changed

    def load_due_offers(self, limit: int = 50) -> list[DueOffer]:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(self.SQL_LOAD_DUE_OFFERS, {"now_iso": now_iso, "limit": limit})
                rows = cur.fetchall()
                return [
                    DueOffer(
                        tracked_offer_id=row[0],
                        offer_id=row[1],
                        mission_id=row[2],
                        url=row[3],
                        canonical_url=row[4],
                        etag=row[5],
                        last_modified=row[6],
                        fail_count=row[7],
                        status=row[8],
                        title=row[9] if len(row) > 9 else None,
                    )
                    for row in rows
                ]

    def save_check_result(
        self,
        offer_id: str,
        result: PriceCheckResult,
        *,
        tracked_offer_id: str | None = None,
        source: str = "live",
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        now_iso = now.isoformat()
        next_at = self.next_check_at(now)
        price_int = self.extract_integer_price(result)
        shipping_int = self.extract_integer_shipping(result)

        with self._connect() as conn:
            with conn.cursor() as cur:
                written = False
                changed = False

                is_success = result.status == "ok" and price_int is not None
                if is_success:
                    cur.execute(self.SQL_LATEST_OBSERVATION, {"offer_id": offer_id})
                    last_row = cur.fetchone()
                    last_obs = (
                        {
                            "id": last_row[0],
                            "price": last_row[1],
                            "shipping": last_row[2],
                            "in_stock": last_row[3],
                            "observed_at": last_row[4],
                            "seq": last_row[5],
                        }
                        if last_row
                        else None
                    )
                    should_write, changed = self.should_record_observation(
                        price=price_int,
                        shipping=shipping_int,
                        in_stock=result.in_stock,
                        last_observation=last_obs,
                        now=now,
                    )
                    if should_write:
                        cur.execute(
                            self.SQL_INSERT_OBSERVATION,
                            {
                                "id": f"obs_{uuid.uuid4().hex[:16]}",
                                "offer_id": offer_id,
                                "price": price_int,
                                "shipping": shipping_int,
                                "in_stock": result.in_stock,
                                "observed_at": result.checked_at or now_iso,
                                "source": source,
                            },
                        )
                        written = True

                    if tracked_offer_id is not None:
                        cur.execute(
                            self.SQL_MARK_TRACKED_OK,
                            {
                                "tracked_offer_id": tracked_offer_id,
                                "checked_at": result.checked_at or now_iso,
                                "next_check_at": next_at,
                                "etag": result.etag,
                                "last_modified": result.last_modified,
                            },
                        )
                elif tracked_offer_id is not None:
                    reason = result.error_detail or f"Check returned status={result.status}"
                    cur.execute(
                        self.SQL_MARK_TRACKED_FAILED,
                        {
                            "tracked_offer_id": tracked_offer_id,
                            "last_error": reason,
                            "checked_at": result.checked_at or now_iso,
                            "next_check_at": next_at,
                        },
                    )
            conn.commit()

        return {"written": written, "changed": changed, "next_check_at": next_at}

    async def sync_due_offers(self, limit: int = 200, force_all: bool = False) -> dict[str, Any]:
        """Sync due offers by running live price checks and saving observations."""
        _ = force_all
        due = self.load_due_offers(limit=limit)
        checked_count = 0
        written_count = 0
        failed_count = 0

        for offer in due:
            res = await check_url(offer.url, use_api_fallback=True, known_title=offer.title)
            checked_count += 1
            meta = self.save_check_result(
                offer_id=offer.offer_id,
                result=res,
                tracked_offer_id=offer.tracked_offer_id,
            )
            if meta.get("written"):
                written_count += 1
            if res.status != "ok":
                failed_count += 1

        return {
            "checked": checked_count,
            "written": written_count,
            "failed": failed_count,
        }


class _NeonHttpClient:
    """Helper for Neon HTTP SQL connection proxy."""

    def __init__(self, dsn: str) -> None:
        self.dsn = dsn
        from urllib.parse import urlparse
        parsed = urlparse(dsn)
        self.endpoint = f"https://{parsed.hostname}/sql" if parsed.hostname else dsn

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        pass

    def cursor(self):
        return _NeonHttpCursor(self.endpoint, self.dsn)


class _NeonHttpCursor:
    def __init__(self, endpoint: str, dsn: str) -> None:
        self.endpoint = endpoint
        self.dsn = dsn
        self._rows = []
        self._rowcount = 0

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        pass

    def execute(self, query: str, params: dict | tuple | None = None):
        # Convert named/positional params to SQL query execution via Neon HTTP API
        # Using synchronous httpx call since cursor protocol is synchronous here
        headers = {
            "Neon-Connection-String": self.dsn,
            "Content-Type": "application/json",
        }
        # Parameter substitution for simple dict/tuple
        sql = query
        if isinstance(params, dict):
            for k, v in params.items():
                sql = sql.replace(f"%({k})s", repr(v) if v is not None else "NULL")
        elif isinstance(params, (list, tuple)):
            for v in params:
                sql = sql.replace("%s", repr(v) if v is not None else "NULL", 1)

        resp = httpx.post(self.endpoint, headers=headers, json={"query": sql}, timeout=15.0)
        if resp.status_code != 200:
            raise RuntimeError(f"Neon HTTP SQL error {resp.status_code}: {resp.text}")
        data = resp.json()
        self._rows = data.get("rows", [])
        self._rowcount = len(self._rows)

    def fetchall(self):
        return self._rows

    def fetchone(self):
        return self._rows[0] if self._rows else None
