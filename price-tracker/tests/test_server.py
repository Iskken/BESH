"""Unit tests for the FastAPI server and DB adapter stubs."""

from __future__ import annotations

import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from price_tracker.db_adapter import JsonlHistoryStore, LurkPostgresAdapter
from price_tracker.models import FieldEvidence, PriceCheckResult
from price_tracker.server import app


def _make_stub_result(**overrides) -> PriceCheckResult:
    defaults = dict(
        url="https://www.pcx.hu/garmin-venu-3s-test",
        final_url="https://www.pcx.hu/garmin-venu-3s-test",
        canonical_url="https://www.pcx.hu/garmin-venu-3s-test",
        retailer="pcx.hu",
        title="Garmin Venu 3S",
        status="ok",
        http_status=200,
        fetch_method="http",
        elapsed_ms=142,
        price=159990.0,
        price_int=159990,
        currency="HUF",
        in_stock=True,
        availability="in_stock",
        shipping=0.0,
        price_evidence=FieldEvidence(source="json_ld", confidence="high", raw_value="159990"),
        stock_evidence=FieldEvidence(source="json_ld", confidence="high", raw_value="InStock"),
        warnings=[],
        error_detail=None,
        etag=None,
        last_modified=None,
        checked_at="2026-12-06T00:00:00+00:00",
    )
    defaults.update(overrides)
    return PriceCheckResult(**defaults)


class ServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_root_serves_html_ui(self) -> None:
        resp = self.client.get("/")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("text/html", resp.headers.get("content-type", ""))
        self.assertIn("Price &amp; Stock Checker", resp.text)
        self.assertIn("/api/check", resp.text)
        self.assertIn("Price not found", resp.text)

    def test_health_endpoint(self) -> None:
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"ok": True})

    def test_check_single_with_stubbed_engine(self) -> None:
        stub = _make_stub_result()
        mock_check = AsyncMock(return_value=stub)
        with patch("price_tracker.engine.check_url", mock_check):
            resp = self.client.post(
                "/api/check",
                json={"url": stub.url, "use_browser": False, "respect_robots": True},
            )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["price"], 159990.0)
        self.assertEqual(data["price_int"], 159990)
        self.assertEqual(data["currency"], "HUF")
        self.assertEqual(data["in_stock"], True)
        mock_check.assert_awaited_once_with(
            stub.url, use_browser=False, respect_robots=True, use_api_fallback=True, known_title=None, check_coupons=False, verify_coupons_in_cart=False
        )

    def test_check_single_bad_scheme_no_network(self) -> None:
        mock_check = AsyncMock(side_effect=AssertionError("network must not be called"))
        with patch("price_tracker.engine.check_url", mock_check):
            resp = self.client.post("/api/check", json={"url": "ftp://x"})
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "error")
        self.assertIsNone(data["price"])
        self.assertIsNone(data["in_stock"])
        self.assertEqual(data["availability"], "unknown")
        self.assertIn("scheme", (data["error_detail"] or "").lower())
        mock_check.assert_not_called()

    def test_check_batch_with_stubbed_engine(self) -> None:
        stub1 = _make_stub_result(url="https://www.pcx.hu/item-1", final_url="https://www.pcx.hu/item-1")
        stub2 = _make_stub_result(
            url="https://example.com",
            final_url="https://example.com",
            retailer="example.com",
            status="no_product_data",
            price=None,
            price_int=None,
            currency=None,
            in_stock=None,
            availability="unknown",
        )
        mock_batch = AsyncMock(return_value=[stub1, stub2])
        with patch("price_tracker.engine.check_urls", mock_batch):
            resp = self.client.post(
                "/api/check-batch",
                json={
                    "urls": ["https://www.pcx.hu/item-1", "ftp://bad", "https://example.com"],
                    "use_browser": True,
                    "respect_robots": False,
                },
            )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(len(data), 3)
        self.assertEqual(data[0]["status"], "ok")
        self.assertEqual(data[1]["status"], "error")
        self.assertEqual(data[2]["status"], "no_product_data")
        self.assertIsNone(data[2]["price"])
        mock_batch.assert_awaited_once_with(
            ["https://www.pcx.hu/item-1", "https://example.com"],
            use_browser=True,
            respect_robots=False,
            use_api_fallback=True,
            check_coupons=False,
            verify_coupons_in_cart=False,
        )

    def test_check_batch_rejects_over_20_urls(self) -> None:
        urls = [f"https://example.com/p/{i}" for i in range(21)]
        resp = self.client.post("/api/check-batch", json={"urls": urls})
        self.assertEqual(resp.status_code, 422)


class DbAdapterTests(unittest.TestCase):
    def test_jsonl_history_store_writes_line(self) -> None:
        stub = _make_stub_result()
        with tempfile.TemporaryDirectory() as tmpdir:
            out_path = Path(tmpdir) / "nested" / "checks.jsonl"
            store = JsonlHistoryStore(out_path)
            self.assertEqual(store.load_due_offers(), [])
            meta = store.save_check_result("off_123", stub)
            self.assertTrue(meta["written"])
            lines = out_path.read_text(encoding="utf-8").splitlines()
            self.assertEqual(len(lines), 1)
            self.assertIn("off_123", lines[0])
            self.assertIn("159990", lines[0])

    def test_postgres_adapter_raises_without_database_url(self) -> None:
        with patch.dict("os.environ", {}, clear=True):
            adapter = LurkPostgresAdapter(database_url="")
            with self.assertRaises(NotImplementedError):
                adapter.load_due_offers()
            with self.assertRaises(NotImplementedError):
                adapter.save_check_result("off_1", _make_stub_result())

    def test_postgres_observation_dedupe_and_failure_rules(self) -> None:
        now = datetime(2026, 12, 6, 12, 0, tzinfo=timezone.utc)
        recent = (now - timedelta(hours=2)).isoformat()
        old = (now - timedelta(hours=25)).isoformat()

        # No price -> never record
        self.assertEqual(
            LurkPostgresAdapter.should_record_observation(
                price=None, shipping=None, in_stock=True, last_observation=None, now=now
            ),
            (False, False),
        )
        # Unchanged and <24h -> skip
        last = {"price": 1000, "shipping": 0, "in_stock": True, "observed_at": recent}
        self.assertEqual(
            LurkPostgresAdapter.should_record_observation(
                price=1000, shipping=0, in_stock=True, last_observation=last, now=now
            ),
            (False, False),
        )
        # Changed price -> write
        self.assertEqual(
            LurkPostgresAdapter.should_record_observation(
                price=950, shipping=0, in_stock=True, last_observation=last, now=now
            ),
            (True, True),
        )
        # Unchanged but >=24h -> write heartbeat
        last_old = {"price": 1000, "shipping": 0, "in_stock": True, "observed_at": old}
        self.assertEqual(
            LurkPostgresAdapter.should_record_observation(
                price=1000, shipping=0, in_stock=True, last_observation=last_old, now=now
            ),
            (True, False),
        )
        # Failure status progression
        self.assertEqual(LurkPostgresAdapter.status_for_fail_count(0), "ok")
        self.assertEqual(LurkPostgresAdapter.status_for_fail_count(1), "stale")
        self.assertEqual(LurkPostgresAdapter.status_for_fail_count(4), "stale")
        self.assertEqual(LurkPostgresAdapter.status_for_fail_count(5), "broken")


if __name__ == "__main__":
    unittest.main()
