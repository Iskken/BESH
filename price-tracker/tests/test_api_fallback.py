import unittest
from unittest.mock import patch, AsyncMock
import os

from price_tracker.config import load_env, get_setting
from price_tracker.api_fallback import parse_serpapi_response, ApiFallbackData, fetch_via_api_fallback, _extract_product_tokens
from price_tracker.scheduler import get_next_1900_cet
from price_tracker.db_adapter import LurkPostgresAdapter
from price_tracker.engine import check_url
from price_tracker.models import FieldEvidence


class TestApiFallbackAndExtras(unittest.IsolatedAsyncioTestCase):

    def test_config_env_loader(self):
        with patch.dict(os.environ, {"TEST_KEY": "test_val"}, clear=False):
            self.assertEqual(get_setting("TEST_KEY"), "test_val")

    def test_extract_product_tokens_no_leading_minus(self):
        url = "https://aqua.hu/okosorak-aktivitasmerok/garmin-venu-3-okosora-fekete-010-02784-01-t1397928"
        tokens = _extract_product_tokens(url, "Garmin Venu 3")
        for t in tokens:
            self.assertFalse(t.startswith("-"), f"Token {t!r} starts with minus!")
        self.assertIn("010-02784-01", tokens)
        self.assertIn("t1397928", tokens)
        self.assertIn("venu", tokens)

    def test_parse_serpapi_response_alza_regression(self):
        data = {
            "organic_results": [
                {
                    "link": "https://www.alza.hu/samsung-galaxy-s26-ultra-d13242132.htm",
                    "title": "Samsung Galaxy S26 Ultra",
                    "rich_snippet": {
                        "top": {"extensions": ["4,9(329)", "619 990 Ft", "Raktáron", "Szállítási díj: 600 Ft", "30 napig visszaküldhető"]}
                    }
                }
            ]
        }
        res = parse_serpapi_response(
            "https://www.alza.hu/samsung-galaxy-s26-ultra-12gb-512gb-black-d13242132.htm",
            "Samsung Galaxy S26 Ultra",
            data
        )
        self.assertIsNotNone(res)
        self.assertEqual(res.price, 619990.0)
        self.assertEqual(res.currency, "HUF")
        self.assertEqual(res.shipping, 600.0)
        self.assertEqual(res.availability, "in_stock")
        self.assertTrue(res.in_stock)

    def test_parse_serpapi_response_aqua_truncated_price(self):
        data = {
            "organic_results": [
                {
                    "link": "https://aqua.hu/okosorak/garmin-venu-3-t1397928",
                    "title": "Garmin Venu 3",
                    "rich_snippet": {
                        "top": {"extensions": ["120 290 Ft", "Készleten"]},
                        "detected_extensions": {"price": 120}
                    }
                }
            ]
        }
        res = parse_serpapi_response(
            "https://aqua.hu/okosorak/garmin-venu-3-t1397928",
            "Garmin Venu 3",
            data
        )
        self.assertIsNotNone(res)
        self.assertEqual(res.price, 120290.0)

    def test_parse_serpapi_response_mediamarkt_no_stock_text(self):
        data = {
            "organic_results": [
                {
                    "link": "https://www.mediamarkt.hu/hu/product/_headset-1341903.html",
                    "title": "Headset",
                    "rich_snippet": {
                        "top": {"extensions": ["35 999 Ft"]}
                    }
                }
            ]
        }
        res = parse_serpapi_response(
            "https://www.mediamarkt.hu/hu/product/_headset-1341903.html",
            "Headset",
            data
        )
        self.assertIsNotNone(res)
        self.assertEqual(res.price, 35999.0)
        self.assertEqual(res.availability, "unknown")
        self.assertIsNone(res.in_stock)

    def test_parse_serpapi_response_rejects_reviews(self):
        data = {
            "organic_results": [
                {
                    "link": "https://www.alza.hu/samsung-galaxy-s26-ultra-d13242132.htm/velemenyek",
                    "rich_snippet": {"top": {"extensions": ["619 990 Ft"]}}
                }
            ]
        }
        res = parse_serpapi_response(
            "https://www.alza.hu/samsung-galaxy-s26-ultra-12gb-512gb-black-d13242132.htm",
            "Samsung Galaxy S26 Ultra",
            data
        )
        self.assertIsNone(res)

    def test_arukereso_never_fetch(self):
        data = {
            "organic_results": [
                {
                    "link": "https://www.arukereso.hu/termek",
                    "rich_snippet": {"top": {"extensions": ["100 Ft"]}}
                }
            ]
        }
        res = parse_serpapi_response("https://www.arukereso.hu/termek", "Product", data)
        self.assertIsNone(res)

    def test_scheduler_next_1900(self):
        nxt = get_next_1900_cet()
        self.assertEqual(nxt.hour, 19)
        self.assertEqual(nxt.minute, 0)

    def test_postgres_adapter_raises_without_url(self):
        adapter = LurkPostgresAdapter(database_url="")
        with self.assertRaises(NotImplementedError):
            adapter.load_due_offers()

    @patch("price_tracker.engine.fetcher.fetch_and_extract")
    @patch("price_tracker.engine.fetch_via_api_fallback")
    async def test_engine_recovers_via_api_fallback(self, mock_fallback, mock_fetch):
        class DummyOutcome:
            status = "blocked_antibot"
            http_status = 403
            fetch_method = "http"
            final_url = "https://example.com/product"
            extraction = None
            warnings = []
            error_detail = "Forbidden"
            etag = None
            last_modified = None

        mock_fetch.return_value = DummyOutcome()
        mock_fallback.return_value = ApiFallbackData(
            price=15000.0,
            currency="HUF",
            availability="in_stock",
            in_stock=True,
            shipping=0.0,
            title="Test Product",
            price_evidence=FieldEvidence(source="serpapi:rich_snippet", confidence="medium", raw_value="15 000 Ft"),
            stock_evidence=FieldEvidence(source="serpapi:rich_snippet", confidence="medium", raw_value="Raktáron"),
            provider="serpapi",
            matched_url="https://example.com/product"
        )

        res = await check_url("https://example.com/product", use_api_fallback=True)
        self.assertEqual(res.status, "ok")
        self.assertEqual(res.fetch_method, "api_fallback")
        self.assertEqual(res.price, 15000.0)
        self.assertEqual(res.availability, "in_stock")
