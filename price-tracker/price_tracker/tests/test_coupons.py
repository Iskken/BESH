import unittest
from unittest.mock import patch, AsyncMock
from price_tracker.models import CouponInfo, StoreProgramInfo, PriceCheckResult
from price_tracker.coupon_planner import fallback_coupon_plan, plan_coupon_queries
from price_tracker.coupons import extract_coupons_from_text, extract_programs_from_results, verify_coupons_and_programs, discover_coupons_and_programs
from price_tracker import server, engine


class TestCouponsAndLoyalty(unittest.IsolatedAsyncioTestCase):

    def test_fallback_coupon_plan_hu(self):
        plan = fallback_coupon_plan("alza.hu", "Garmin Fenix 7")
        self.assertTrue(any("kuponkód" in q for q in plan.coupon_queries))
        self.assertTrue(any("hűségprogram" in q for q in plan.program_queries))

    def test_fallback_coupon_plan_global(self):
        plan = fallback_coupon_plan("example.com", "Test Product")
        self.assertTrue(any("promo code" in q for q in plan.coupon_queries))
        self.assertTrue(any("loyalty club" in q for q in plan.program_queries))

    def test_extract_coupons_filtering_false_positives(self):
        text = "Kuponkód: EXTRA10 for 10% off. Ignore HTML, HTTPS, S26, 512GB, HUF, and valid promo code SAVE_20!"
        coupons = extract_coupons_from_text(text, "https://example.com")
        codes = [c.code for c in coupons]
        self.assertIn("EXTRA10", codes)
        self.assertIn("SAVE_20", codes)
        self.assertNotIn("HTML", codes)
        self.assertNotIn("HTTPS", codes)
        self.assertNotIn("S26", codes)
        self.assertNotIn("512GB", codes)
        self.assertNotIn("HUF", codes)

    def test_extract_coupons_requires_trigger(self):
        text = "RANDOMTEXT WITHOUT TRIGGER EXTRA10"
        coupons = extract_coupons_from_text(text, "https://example.com")
        self.assertEqual(len(coupons), 0)

    def test_extract_programs_from_results(self):
        results = [
            {"title": "AlzaPlus+ ingyen szállítás", "link": "https://www.alza.hu/alzaplus", "snippet": "Korlátlan ingyen szállítás."},
            {"title": "eMAG Genius klub", "link": "https://www.emag.hu/genius", "snippet": "Exkluzív kedvezmények."},
            {"title": "Hírlevél feliratkozás alza", "link": "https://www.alza.hu/newsletter", "snippet": "Kérj 5000 Ft kedvezményt."}
        ]
        programs = extract_programs_from_results("alza.hu", results)
        self.assertTrue(any(p.name == "AlzaPlus+" for p in programs))
        self.assertTrue(any(p.program_type == "newsletter" for p in programs))

    async def test_verify_coupons_expiry_and_min_spend(self):
        coupons = [
            CouponInfo(code="OLD10", expires_at="2020-01-01", active=True),
            CouponInfo(code="BIG50", min_spend=100000.0, active=True)
        ]
        programs = []
        c_res, p_res = await verify_coupons_and_programs(coupons, programs, product_price=20000.0)
        self.assertEqual(c_res[0].status, "expired")
        self.assertFalse(c_res[0].active)
        self.assertEqual(c_res[1].status, "not_applicable")
        self.assertFalse(c_res[1].active)

    @patch("price_tracker.coupon_planner.httpx.AsyncClient")
    async def test_plan_coupon_queries_openai(self, mock_client_cls):
        mock_response = AsyncMock()
        mock_response.status_code = 200
        mock_response.json = lambda: {
            "choices": [{
                "message": {
                    "content": '{"coupon_queries": ["alza kuponkód", "alza promo"], "program_queries": ["alzaplus"], "reason": "test"}'
                }
            }]
        }
        mock_client = AsyncMock()
        mock_client.post.return_value = mock_response
        mock_client.__aenter__.return_value = mock_client
        mock_client_cls.return_value = mock_client

        with patch("price_tracker.config.get_setting", side_effect=lambda k: "fake-key" if k == "OPENAI_API_KEY" else "gpt-5-mini" if k == "LLM_MODEL" else None):
            plan = await plan_coupon_queries("https://www.alza.hu/garmin", "Garmin")
            self.assertIn("alza kuponkód", plan.coupon_queries)
            self.assertEqual(plan.reason, "test")

    @patch("price_tracker.coupons.plan_coupon_queries")
    @patch("price_tracker.api_fallback.serpapi_search_raw")
    async def test_discover_coupons_and_programs(self, mock_serp, mock_plan):
        mock_plan.return_value = type("Plan", (), {"coupon_queries": ["test kupon"], "program_queries": ["test klub"]})()
        mock_serp.return_value = {
            "organic_results": [
                {"title": "Kuponkód: SAVE15", "link": "https://example.com/coupon", "snippet": "Használd a SAVE15 kódot 15% kedvezményért."},
                {"title": "AlzaPlus+ klub alza", "link": "https://www.alza.hu/club", "snippet": "Ingyenes szállítás klubtagság alza."}
            ]
        }
        summary = await discover_coupons_and_programs("https://www.alza.hu/item", title="Garmin", product_price=10000.0, page_html="<html>Kuponkód: TEST50 for 5000 Ft off</html>")
        codes = [c.code for c in summary.coupons]
        self.assertIn("TEST50", codes)
        self.assertTrue(any(p.name == "AlzaPlus+" for p in summary.programs))
