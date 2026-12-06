"""Unit tests for coupon planning, extraction, verification, engine, and server endpoints."""

from __future__ import annotations

import json
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from price_tracker import api_fallback, coupon_planner, coupons, engine, fetcher
from price_tracker.extractors import ExtractionResult
from price_tracker.models import (
    CouponCheckSummary,
    CouponInfo,
    FieldEvidence,
    PriceCheckResult,
    StoreProgramInfo,
)
from price_tracker.server import app


class CouponPlannerTests(unittest.IsolatedAsyncioTestCase):
    def test_fallback_coupon_plan_hu_and_global(self) -> None:
        hu_plan = coupon_planner.fallback_coupon_plan("www.alza.hu", "Samsung Galaxy S26 Ultra")
        self.assertEqual(len(hu_plan.coupon_queries), 2)
        self.assertEqual(len(hu_plan.program_queries), 2)
        self.assertTrue(any("kupon" in q.lower() for q in hu_plan.coupon_queries))
        self.assertTrue(any("hűségprogram" in q.lower() or "klub" in q.lower() for q in hu_plan.program_queries))

        global_plan = coupon_planner.fallback_coupon_plan("www.bestbuy.com", "Sony WH-1000XM5")
        self.assertEqual(len(global_plan.coupon_queries), 2)
        self.assertEqual(len(global_plan.program_queries), 1)
        self.assertTrue(any("promo code" in q.lower() or "coupon" in q.lower() for q in global_plan.coupon_queries))
        self.assertTrue(any("loyalty" in q.lower() for q in global_plan.program_queries))

    def test_validate_and_clean_queries_sanitization(self) -> None:
        raw = [
            "site:alza.hu kuponkód",
            "https://alza.hu/promo",
            "alza.hu one two three four five six seven eight nine ten",
            "alza kupon 2026",
            "alza kupon 2026",  # duplicate
            "alza kedvezmény",
            "alza extra third query",
        ]
        cleaned = coupon_planner._validate_and_clean_queries(raw, max_count=2)
        self.assertEqual(len(cleaned), 2)
        self.assertEqual(cleaned[0], "alza.hu one two three four five six seven")
        self.assertEqual(cleaned[1], "alza kupon 2026")
        for q in cleaned:
            self.assertNotIn("site:", q.lower())
            self.assertLessEqual(len(q.split()), 8)

    async def test_plan_coupon_queries_mocked_openai_json(self) -> None:
        payload_content = json.dumps({
            "coupon_queries": [
                "site:alza.hu bad query",
                "alza hu kuponkód 2026",
                "alza samsung galaxy s26 ultra kupon kedvezmény extra hosszú",
            ],
            "program_queries": [
                "alzaplus hűségprogram kedvezmény",
            ],
            "reason": "Search official HU coupons and AlzaPlus+",
        })
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "choices": [{"message": {"content": payload_content}}]
        }

        mock_client = AsyncMock()
        mock_client.post.return_value = mock_resp
        mock_client.__aenter__.return_value = mock_client
        mock_client.__aexit__.return_value = False

        def fake_setting(name: str, default=None):
            if name == "OPENAI_API_KEY":
                return "sk-test-fake"
            if name == "LLM_PROVIDER":
                return "openai"
            if name == "LLM_MODEL":
                return "gpt-4o-mini"
            return default

        with patch("price_tracker.coupon_planner.config.get_setting", side_effect=fake_setting):
            with patch("price_tracker.coupon_planner.httpx.AsyncClient", return_value=mock_client):
                plan = await coupon_planner.plan_coupon_queries(
                    "https://www.alza.hu/samsung-galaxy-s26-ultra",
                    "Samsung Galaxy S26 Ultra",
                )

        self.assertEqual(plan.coupon_queries[0], "alza hu kuponkód 2026")
        self.assertEqual(len(plan.coupon_queries[1].split()), 8)
        self.assertEqual(plan.program_queries, ["alzaplus hűségprogram kedvezmény"])
        self.assertEqual(plan.reason, "Search official HU coupons and AlzaPlus+")


class CouponExtractionAndVerificationTests(unittest.IsolatedAsyncioTestCase):
    def test_extract_coupons_from_text_valid_and_false_positives(self) -> None:
        text = "\n".join([
            "Samsung Galaxy S26 Ultra 512GB Black HUF 619990",
            "Használd a kuponkód: EXTRA10 mezőt 20% kedvezményhez, min. 50 000 Ft felett, érvényes: 2027-12-31",
            "Short line without trigger EXTRA99",
            "Use promo code: SPRING for free gift",
            "Use promo code: click here for SAMSUNG ALZA EMAG AQUA PEPITA OKOSORA TELEFON MOBIL",
            "Kuponkód nélkül: S26 512GB HUF SAMSUNG APPLE GARMIN ULTRA BLACK PRO MAX PLUS",
        ])
        found = coupons.extract_coupons_from_text(text, source_url="https://www.alza.hu/promo")
        codes = [c.code for c in found]
        self.assertIn("EXTRA10", codes)
        self.assertIn("SPRING", codes)
        self.assertNotIn("EXTRA99", codes)
        self.assertNotIn("CLICK", codes)
        for bad in ("S26", "512GB", "HUF", "SAMSUNG", "ALZA", "PEPITA", "OKOSORA", "TELEFON", "MOBIL"):
            self.assertNotIn(bad, codes)

        extra = next(c for c in found if c.code == "EXTRA10")
        self.assertEqual(extra.min_spend, 50000.0)
        self.assertEqual(extra.expires_at, "2027-12-31")
        self.assertEqual(extra.source_url, "https://www.alza.hu/promo")

    def test_extract_programs_from_results_filters_and_deduplicates(self) -> None:
        results = [
            {
                "title": "AlzaPlus+ tagság",
                "link": "https://www.alza.hu/alzaplus",
                "snippet": "Ingyenes szállítás AlzaPlus+ hűségprogram tagoknak.",
            },
            {
                "title": "AlzaPlus+ duplikátum",
                "link": "https://shop.alza.hu/alzaplus-info",
                "snippet": "AlzaPlus+ előfizetés.",
            },
            {
                "title": "eMAG Genius",
                "link": "https://www.emag.hu/genius",
                "snippet": "eMAG Genius hűségprogram ingyenes szállítással.",
            },
            {
                "title": "MediaMarkt Club",
                "link": "https://www.mediamarkt.hu/club",
                "snippet": "Csatlakozz a MediaMarkt Club programhoz.",
            },
            {
                "title": "Hírlevél feliratkozás",
                "link": "https://www.alza.hu/hirlevel",
                "snippet": "Alza hírlevél feliratkozás 2000 Ft kuponnal.",
            },
            {
                "title": "Random Third-Party Club",
                "link": "https://other-store.hu/club",
                "snippet": "Other store VIP loyalty club.",
            },
        ]

        alza_progs = coupons.extract_programs_from_results("www.alza.hu", results)
        alza_names = [p.name for p in alza_progs]
        self.assertEqual(alza_names, ["AlzaPlus+", "Newsletter Discount"])

        emag_progs = coupons.extract_programs_from_results("emag.hu", results)
        self.assertEqual([p.name for p in emag_progs], ["eMAG Genius"])

        mm_progs = coupons.extract_programs_from_results("mediamarkt.hu", results)
        self.assertEqual([p.name for p in mm_progs], ["MediaMarkt Club"])

    def test_extract_programs_rejects_social_and_coupon_aggregators(self) -> None:
        results = [
            {
                "title": "Alza Benefit program",
                "link": "https://www.alza.hu/benefit",
                "snippet": "Kedvezmények Alza Benefit tagoknak.",
            },
            {
                "title": "Alza.hu mentions",
                "link": "https://www.facebook.com/alza.hu/mentions/",
                "snippet": "Alza VIP hűségprogram és kuponok Facebookon.",
            },
            {
                "title": "Alza cashback és kupon",
                "link": "https://www.tiplino.hu/webaruhaz/alza",
                "snippet": "Alza pénzvisszatérítés cashback Tiplino.",
            },
        ]
        progs = coupons.extract_programs_from_results("alza.hu", results)
        self.assertEqual(len(progs), 1)
        self.assertEqual(progs[0].name, "Alza Benefit")
        self.assertEqual(progs[0].official_url, "https://www.alza.hu/benefit")

    async def test_verify_coupons_and_programs_rules(self) -> None:
        c_expired = CouponInfo(code="OLD10", expires_at="2020-01-01")
        c_min_spend = CouponInfo(code="BIG50", min_spend=200000.0)
        c_confirmed = CouponInfo(code="SAVE10")
        c_rejected = CouponInfo(code="NOPE10")

        p_ok = StoreProgramInfo(
            name="AlzaPlus+",
            program_type="loyalty_club",
            official_url="https://www.alza.hu/alzaplus",
        )
        p_404 = StoreProgramInfo(
            name="Old Promo",
            program_type="newsletter",
            official_url="https://www.alza.hu/missing-promo",
        )

        async def fake_cart_verify(product_url: str, code: str, product_price: float | None):
            if code == "SAVE10":
                return ("confirmed_in_cart", 90000.0, "Applied in cart")
            return ("rejected", None, "Invalid coupon in cart")

        async def fake_head(url: str):
            resp = MagicMock()
            resp.status_code = 404 if "missing-promo" in url else 200
            return resp

        mock_client = AsyncMock()
        mock_client.head.side_effect = fake_head
        mock_client.__aenter__.return_value = mock_client
        mock_client.__aexit__.return_value = False

        with patch("price_tracker.coupons._try_verify_coupon_in_cart", side_effect=fake_cart_verify):
            with patch("price_tracker.coupons.httpx.AsyncClient", return_value=mock_client):
                res_coupons, res_programs = await coupons.verify_coupons_and_programs(
                    [c_expired, c_min_spend, c_confirmed, c_rejected],
                    [p_ok, p_404],
                    product_price=100000.0,
                    product_url="https://www.alza.hu/product",
                    verify_in_cart=True,
                )

        self.assertEqual(res_coupons[0].status, "expired")
        self.assertFalse(res_coupons[0].active)
        self.assertEqual(res_coupons[1].status, "not_applicable")
        self.assertFalse(res_coupons[1].active)
        self.assertEqual(res_coupons[2].status, "confirmed_in_cart")
        self.assertTrue(res_coupons[2].active)
        self.assertEqual(res_coupons[2].discounted_price, 90000.0)
        self.assertEqual(res_coupons[3].status, "rejected")
        self.assertFalse(res_coupons[3].active)

        self.assertTrue(res_programs[0].active)
        self.assertFalse(res_programs[1].active)
        self.assertIn("404", res_programs[1].checked_note or "")

    async def test_discover_coupons_and_programs_concurrent_serp(self) -> None:
        plan = coupon_planner.CouponPlan(
            coupon_queries=["alza kuponkód 2026"],
            program_queries=["alza hűségprogram"],
        )
        serp_mock = AsyncMock(side_effect=[
            {
                "organic_results": [
                    {
                        "title": "Alza kuponok",
                        "link": "https://www.alza.hu/kuponok",
                        "snippet": "Használd a kuponkód: ALZA20 kódot.",
                    }
                ]
            },
            {
                "organic_results": [
                    {
                        "title": "AlzaPlus+",
                        "link": "https://www.alza.hu/alzaplus",
                        "snippet": "AlzaPlus+ hűségprogram tagság.",
                    }
                ]
            },
        ])
        mock_head_resp = MagicMock(status_code=200)
        mock_client = AsyncMock()
        mock_client.head.return_value = mock_head_resp
        mock_client.__aenter__.return_value = mock_client
        mock_client.__aexit__.return_value = False

        with patch("price_tracker.coupons.plan_coupon_queries", AsyncMock(return_value=plan)):
            with patch("price_tracker.coupons.api_fallback.serpapi_search_raw", serp_mock):
                with patch("price_tracker.coupons.httpx.AsyncClient", return_value=mock_client):
                    summary = await coupons.discover_coupons_and_programs(
                        "https://www.alza.hu/product",
                        title="Product",
                        product_price=100000.0,
                        page_html="<div>Promo code: PAGE15</div>",
                    )

        self.assertEqual(serp_mock.await_count, 2)
        self.assertEqual(summary.queries, ["alza kuponkód 2026", "alza hűségprogram"])
        codes = {c.code for c in summary.coupons}
        self.assertEqual(codes, {"PAGE15", "ALZA20"})
        self.assertEqual([p.name for p in summary.programs], ["AlzaPlus+"])


class ApiFallbackAndFetcherRawHtmlTests(unittest.IsolatedAsyncioTestCase):
    async def test_serpapi_search_raw_missing_key_and_success(self) -> None:
        with patch("price_tracker.api_fallback.get_setting", return_value=None):
            res = await api_fallback.serpapi_search_raw("alza kupon", "www.alza.hu")
            self.assertIsNone(res)

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {"organic_results": [{"title": "OK"}]}
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client.__aenter__.return_value = mock_client
        mock_client.__aexit__.return_value = False

        with patch("price_tracker.api_fallback.get_setting", return_value="fake-serp-key"):
            with patch("price_tracker.api_fallback.httpx.AsyncClient", return_value=mock_client):
                res = await api_fallback.serpapi_search_raw("alza kupon", "www.alza.hu")

        self.assertEqual(res, {"organic_results": [{"title": "OK"}]})
        call_kwargs = mock_client.get.call_args.kwargs
        self.assertEqual(call_kwargs["params"]["engine"], "google")
        self.assertEqual(call_kwargs["params"]["q"], "alza kupon")
        self.assertEqual(call_kwargs["params"]["gl"], "hu")
        self.assertEqual(call_kwargs["params"]["hl"], "hu")
        self.assertEqual(call_kwargs["params"]["google_domain"], "google.hu")
        self.assertEqual(call_kwargs["params"]["api_key"], "fake-serp-key")

    async def test_fetcher_stores_raw_html_on_outcome(self) -> None:
        sample_html = "<html><body><h1>Test</h1><p>Price 1000 Ft</p></body></html>"

        class FakeStreamResp:
            status_code = 200
            headers = {"etag": '"v1"'}
            encoding = "utf-8"

            async def aiter_bytes(self):
                yield sample_html.encode("utf-8")

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

        class FakeHttpClient:
            def stream(self, method, url, headers=None):
                return FakeStreamResp()

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

        ext = ExtractionResult(
            title="Test",
            price=1000.0,
            currency="HUF",
            availability="in_stock",
        )

        with patch("price_tracker.fetcher.validate_url_ssrf", AsyncMock(return_value=(True, None, None))):
            with patch("price_tracker.fetcher.httpx.AsyncClient", return_value=FakeHttpClient()):
                with patch("price_tracker.fetcher.extract", return_value=ext):
                    outcome = await fetcher.fetch_and_extract(
                        "https://www.alza.hu/test",
                        use_browser=False,
                        respect_robots=False,
                    )

        self.assertEqual(outcome.status, "ok")
        self.assertEqual(outcome.raw_html, sample_html)


class EngineAndServerCouponTests(unittest.IsolatedAsyncioTestCase):
    async def test_engine_check_url_passes_raw_html_to_coupons(self) -> None:
        outcome = fetcher.FetchOutcome(
            url="https://www.alza.hu/product",
            final_url="https://www.alza.hu/product",
            status="ok",
            http_status=200,
            fetch_method="http",
            extraction=ExtractionResult(
                title="Phone",
                price=200000.0,
                currency="HUF",
                availability="in_stock",
                price_evidence=FieldEvidence(source="json_ld", confidence="high", raw_value="200000"),
                stock_evidence=FieldEvidence(source="json_ld", confidence="high", raw_value="InStock"),
            ),
            raw_html="<div>Kuponkód: SAVE10</div>",
        )
        summary = CouponCheckSummary(
            url="https://www.alza.hu/product",
            retailer="Alza",
            queries=["alza kupon"],
            coupons=[CouponInfo(code="SAVE10")],
            programs=[StoreProgramInfo(name="AlzaPlus+", program_type="loyalty_club", official_url="https://www.alza.hu/alzaplus")],
        )
        mock_discover = AsyncMock(return_value=summary)

        with patch("price_tracker.engine.fetcher.fetch_and_extract", AsyncMock(return_value=outcome)):
            with patch("price_tracker.engine.discover_coupons_and_programs", mock_discover):
                res = await engine.check_url(
                    "https://www.alza.hu/product",
                    use_api_fallback=False,
                    check_coupons=True,
                    verify_coupons_in_cart=True,
                )

        mock_discover.assert_awaited_once_with(
            "https://www.alza.hu/product",
            title="Phone",
            product_price=200000.0,
            page_html="<div>Kuponkód: SAVE10</div>",
            verify_in_cart=True,
        )
        self.assertEqual([c.code for c in res.coupons], ["SAVE10"])
        self.assertEqual([p.name for p in res.programs], ["AlzaPlus+"])
        self.assertEqual(res.coupon_queries, ["alza kupon"])


class ServerCouponEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_post_api_coupons(self) -> None:
        summary = CouponCheckSummary(
            url="https://www.alza.hu/product",
            retailer="Alza",
            queries=["alza kupon 2026"],
            coupons=[CouponInfo(code="ALZA10", discount_text="10%")],
            programs=[StoreProgramInfo(name="AlzaPlus+", program_type="loyalty_club", official_url="https://www.alza.hu/alzaplus")],
        )
        mock_discover = AsyncMock(return_value=summary)
        with patch("price_tracker.server.discover_coupons_and_programs", mock_discover):
            resp = self.client.post(
                "/api/coupons",
                json={"url": "https://www.alza.hu/product", "title": "Phone", "product_price": 100000},
            )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["retailer"], "Alza")
        self.assertEqual(data["coupons"][0]["code"], "ALZA10")
        self.assertEqual(data["programs"][0]["name"], "AlzaPlus+")

    def test_post_api_check_with_coupons_true(self) -> None:
        stub = PriceCheckResult(
            url="https://www.alza.hu/product",
            final_url="https://www.alza.hu/product",
            retailer="alza.hu",
            title="Phone",
            status="ok",
            http_status=200,
            fetch_method="http",
            elapsed_ms=50,
            price=100000.0,
            price_int=100000,
            currency="HUF",
            in_stock=True,
            availability="in_stock",
            checked_at="2026-12-06T00:00:00Z",
            coupons=[CouponInfo(code="ALZA10")],
            programs=[StoreProgramInfo(name="AlzaPlus+", program_type="loyalty_club", official_url="https://www.alza.hu/alzaplus")],
            coupon_queries=["alza kupon 2026"],
        )
        mock_check = AsyncMock(return_value=stub)
        with patch("price_tracker.engine.check_url", mock_check):
            resp = self.client.post(
                "/api/check",
                json={
                    "url": "https://www.alza.hu/product",
                    "check_coupons": True,
                    "verify_coupons_in_cart": True,
                },
            )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["coupons"][0]["code"], "ALZA10")
        self.assertEqual(data["programs"][0]["name"], "AlzaPlus+")
        self.assertEqual(data["coupon_queries"], ["alza kupon 2026"])
        mock_check.assert_awaited_once_with(
            "https://www.alza.hu/product",
            use_browser=True,
            respect_robots=True,
            use_api_fallback=True,
            known_title=None,
            check_coupons=True,
            verify_coupons_in_cart=True,
        )


if __name__ == "__main__":
    unittest.main()
