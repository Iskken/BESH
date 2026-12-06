from __future__ import annotations

import asyncio
from pathlib import Path
import socket
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from price_tracker import check_url, check_urls, shutdown
from price_tracker.extractors import extract

FIXTURES_DIR = (
    Path(__file__).resolve().parents[2]
    / "apps"
    / "web"
    / "src"
    / "server"
    / "live"
    / "__fixtures__"
)


def _read_fixture(name: str) -> str:
    return (FIXTURES_DIR / name).read_text(encoding="utf-8")


class TestRealFixtures(unittest.TestCase):
    def test_emag_hu_fixture(self) -> None:
        html = _read_fixture("page-www.emag.hu.html")
        res = extract(
            html,
            "https://www.emag.hu/garmin-venu-3s-okosora-elefantcsont-kremarany-szilikon-szijjal-010-02785-04/pd/DWG4FYYBM/",
        )
        self.assertFalse(res.is_challenge)
        self.assertEqual(res.price, 159990.0)
        self.assertEqual(res.currency, "HUF")
        self.assertEqual(res.availability, "in_stock")
        self.assertEqual(res.price_evidence.source, "json_ld")

    def test_notebook_hu_fixture(self) -> None:
        html = _read_fixture("page-www.notebook.hu.html")
        res = extract(
            html,
            "https://www.notebook.hu/garmin-venu-3s-okosora-francia-szurke-kremarany-szilikon-szijjal-505365-363039",
        )
        self.assertFalse(res.is_challenge)
        self.assertEqual(res.price, 129900.0)
        self.assertEqual(res.currency, "HUF")
        self.assertIsNone(res.shipping)
        self.assertEqual(res.availability, "in_stock")

    def test_konzolstudio_hu_microdata_fixture(self) -> None:
        html = _read_fixture("page-www.konzolstudio.hu.html")
        res = extract(
            html,
            "https://www.konzolstudio.hu/garmin-venu-3-okosora-fekete-010-02784-01-191003",
        )
        self.assertFalse(res.is_challenge)
        self.assertEqual(res.price, 131990.0)
        self.assertEqual(res.currency, "HUF")
        self.assertEqual(res.availability, "in_stock")
        self.assertEqual(res.price_evidence.source, "microdata")

    def test_garmin_hu_challenge_fixture(self) -> None:
        html = _read_fixture("page-garmin.hu.html")
        res = extract(html, "https://garmin.hu/termek/venu-3/")
        self.assertTrue(res.is_challenge)
        self.assertIsNone(res.price)
        self.assertEqual(res.availability, "unknown")


class TestSyntheticExtraction(unittest.TestCase):
    def test_price_only_page(self) -> None:
        html = """
        <html><head><title>Widget</title>
        <meta property="product:price:amount" content="49.99">
        <meta property="product:price:currency" content="EUR">
        </head><body><h1>Widget</h1></body></html>
        """
        res = extract(html, "https://shop.example.com/widget")
        self.assertEqual(res.price, 49.99)
        self.assertEqual(res.currency, "EUR")
        self.assertEqual(res.availability, "unknown")
        self.assertEqual(res.price_evidence.source, "og")

    def test_stock_only_page(self) -> None:
        html = """
        <html><head><title>Widget</title></head>
        <body><h1>Widget</h1><div class="stock-status">Raktáron</div></body></html>
        """
        res = extract(html, "https://shop.example.com/widget")
        self.assertIsNone(res.price)
        self.assertEqual(res.availability, "in_stock")
        self.assertEqual(res.stock_evidence.source, "dom")

    def test_blog_article_page(self) -> None:
        html = """
        <html><head><title>Review: Best Smartwatches 2026</title></head>
        <body><article><h1>Best Smartwatches</h1>
        <p>This great watch costs around 150 000 Ft in stores.</p>
        </article></body></html>
        """
        res = extract(html, "https://blog.example.com/smartwatches")
        self.assertIsNone(res.price)
        self.assertEqual(res.availability, "unknown")

    def test_dom_negative_stock_and_installment_ignored(self) -> None:
        html = """
        <html><body>
          <div class="price-monthly">havi 9 990 Ft</div>
          <div class="availability-badge">Nincs raktáron</div>
        </body></html>
        """
        res = extract(html, "https://shop.example.com/item")
        self.assertIsNone(res.price)
        self.assertEqual(res.availability, "out_of_stock")

    def test_dom_strips_related_and_old_price_and_detects_ambiguity(self) -> None:
        html_clean = """
        <html><body>
          <del class="price">199 990 Ft</del>
          <div class="old-price">199 990 Ft</div>
          <div class="related-products"><span class="price">55 000 Ft</span></div>
          <div class="product-new-price">159 990 Ft</div>
        </body></html>
        """
        res = extract(html_clean, "https://shop.example.com/item")
        self.assertEqual(res.price, 159990.0)
        self.assertEqual(res.currency, "HUF")

        html_ambig = """
        <html><body>
          <span class="price-main">159 990 Ft</span>
          <span class="price-alt">149 990 Ft</span>
        </body></html>
        """
        res_ambig = extract(html_ambig, "https://shop.example.com/item")
        self.assertIsNone(res_ambig.price)
        self.assertIn("ambiguous_dom_prices", res_ambig.warnings)

    def test_jsonld_graph_productgroup_and_shipping(self) -> None:
        html = """
        <html><head>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "ProductGroup",
              "name": "Running Shoe",
              "hasVariant": [
                {
                  "@type": "Product",
                  "offers": {
                    "@type": "Offer",
                    "url": "https://shop.example.com/shoe?size=42",
                    "price": "29990",
                    "priceCurrency": "HUF",
                    "availability": "https://schema.org/OutOfStock"
                  }
                },
                {
                  "@type": "Product",
                  "offers": {
                    "@type": "Offer",
                    "url": "https://shop.example.com/shoe?size=43",
                    "price": "31990",
                    "priceCurrency": "HUF",
                    "availability": "https://schema.org/InStock",
                    "shippingDetails": {
                      "@type": "OfferShippingDetails",
                      "shippingRate": {
                        "@type": "MonetaryAmount",
                        "value": "0",
                        "currency": "HUF"
                      }
                    }
                  }
                }
              ]
            }
          ]
        }
        </script>
        </head><body></body></html>
        """
        res = extract(html, "https://shop.example.com/shoe?size=43")
        self.assertEqual(res.title, "Running Shoe")
        self.assertEqual(res.price, 31990.0)
        self.assertEqual(res.currency, "HUF")
        self.assertEqual(res.availability, "in_stock")
        self.assertEqual(res.shipping, 0.0)

    def test_embedded_state_next_and_datalayer(self) -> None:
        html = """
        <html><body>
        <script id="__NEXT_DATA__" type="application/json">
        {"props":{"pageProps":{"product":{"name":"Lamp","price":24.50,"currency":"EUR","inStock":true}}}}
        </script>
        </body></html>
        """
        res = extract(html, "https://shop.example.com/lamp")
        self.assertEqual(res.price, 24.50)
        self.assertEqual(res.currency, "EUR")
        self.assertEqual(res.availability, "in_stock")
        self.assertEqual(res.price_evidence.source, "embedded_state")

    def test_passive_recaptcha_form_captcha_and_jsd_not_challenge(self) -> None:
        html_recaptcha_and_jsd = """
        <html><head>
          <title>Garmin Venu 3S - Shop</title>
          <script async src="https://www.google.com/recaptcha/api.js"></script>
          <script>
            window.CFG = {"captcha_enabled": 1, "google_recaptcha_keys": {"register": "abc"}};
            var u = '/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=123';
          </script>
          <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Product","name":"Garmin Venu 3S",
           "offers":{"@type":"Offer","price":"159990","priceCurrency":"HUF","availability":"https://schema.org/InStock"}}
          </script>
        </head><body><h1>Garmin Venu 3S</h1></body></html>
        """
        res1 = extract(html_recaptcha_and_jsd, "https://shop.example.hu/venu-3s")
        self.assertFalse(res1.is_challenge)
        self.assertEqual(res1.price, 159990.0)
        self.assertEqual(res1.currency, "HUF")
        self.assertEqual(res1.availability, "in_stock")

        html_form_captcha = """
        <html><head><title>Garmin Venu 3S</title></head>
        <body>
          <div itemscope itemtype="http://schema.org/Product">
            <h1 itemprop="name">Garmin Venu 3S</h1>
            <div itemprop="offers" itemscope itemtype="http://schema.org/Offer">
              <meta itemprop="priceCurrency" content="HUF">
              <span itemprop="price" content="143990">143 990 Ft</span>
              <link itemprop="availability" href="http://schema.org/InStock">
            </div>
          </div>
          <form class="form-element-captcha">
            <input type="text" name="captcha" id="form-element-captcha">
          </form>
        </body></html>
        """
        res2 = extract(html_form_captcha, "https://shop.example.hu/venu-3s-form")
        self.assertFalse(res2.is_challenge)
        self.assertEqual(res2.price, 143990.0)
        self.assertEqual(res2.currency, "HUF")
        self.assertEqual(res2.availability, "in_stock")

    def test_active_challenge_markers_detected(self) -> None:
        cf_html = (
            "<html><head><title>Cloudflare</title></head>"
            "<body><script src='/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1'></script>"
            "</body></html>"
        )
        self.assertTrue(extract(cf_html, "https://shop.example.com/p").is_challenge)

        dd_html = (
            "<html><head><title>Verification</title></head>"
            "<body><iframe src='https://geo.captcha-delivery.com/captcha/?initialCid=1'></iframe>"
            "</body></html>"
        )
        self.assertTrue(extract(dd_html, "https://shop.example.com/p").is_challenge)

        denied_html = (
            "<html><head><title>Access Denied</title></head>"
            "<body><h1>Access Denied</h1><p>You don't have permission.</p></body></html>"
        )
        self.assertTrue(extract(denied_html, "https://shop.example.com/p").is_challenge)


class TestEngineGuards(unittest.TestCase):
    def test_ssrf_loopback_blocked_without_network(self) -> None:
        with patch("httpx.AsyncClient") as mock_client:
            res = asyncio.run(check_url("http://127.0.0.1:3000"))
        mock_client.assert_not_called()
        self.assertEqual(res.status, "error")
        self.assertIsNone(res.price)
        self.assertIsNone(res.in_stock)
        self.assertEqual(res.fetch_method, "none")

    def test_arukereso_blocked_robots_without_network(self) -> None:
        for url in (
            "https://www.arukereso.hu/okosora-c4185/garmin/venu-3-p100/",
            "https://argep.hu/product_123.html",
            "https://sub.themacindex.com/macbook",
        ):
            with patch("httpx.AsyncClient") as mock_client:
                res = asyncio.run(check_url(url))
            mock_client.assert_not_called()
            self.assertEqual(res.status, "blocked_robots")
            self.assertEqual(res.error_detail, "price-comparison site")
            self.assertIsNone(res.price)
            self.assertIsNone(res.in_stock)

    def test_ssrf_blocks_private_and_resolved_ips(self) -> None:
        for url in (
            "http://localhost:8080/test",
            "http://10.0.0.1/admin",
            "http://169.254.169.254/latest/meta-data/",
            "http://[::1]:8000/",
            "ftp://example.com/file",
        ):
            with patch("httpx.AsyncClient") as mock_client:
                res = asyncio.run(check_url(url))
            mock_client.assert_not_called()
            self.assertEqual(res.status, "error")

        fake_dns = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 0))]
        with patch("socket.getaddrinfo", return_value=fake_dns), patch(
            "httpx.AsyncClient"
        ) as mock_client:
            res = asyncio.run(check_url("https://evil.example.com/item"))
        mock_client.assert_not_called()
        self.assertEqual(res.status, "error")
        self.assertIn("127.0.0.1", res.error_detail or "")

    def test_http_statuses_and_playwright_fallback_mocked(self) -> None:
        public_dns = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0))]

        def _make_stream_cm(status_code: int, body: bytes, headers: dict[str, str] | None = None):
            resp = MagicMock()
            resp.status_code = status_code
            resp.headers = headers or {}
            resp.encoding = "utf-8"

            async def _aiter_bytes():
                yield body

            resp.aiter_bytes = _aiter_bytes
            cm = AsyncMock()
            cm.__aenter__.return_value = resp
            cm.__aexit__.return_value = False
            return cm

        # 403 -> blocked_antibot
        client_403 = AsyncMock()
        client_403.stream = MagicMock(return_value=_make_stream_cm(403, b"Forbidden"))
        cm_403 = AsyncMock()
        cm_403.__aenter__.return_value = client_403
        cm_403.__aexit__.return_value = False

        with patch("socket.getaddrinfo", return_value=public_dns), patch(
            "httpx.AsyncClient", return_value=cm_403
        ):
            res_403 = asyncio.run(
                check_url("https://shop.example.com/p1", respect_robots=False)
            )
        self.assertEqual(res_403.status, "blocked_antibot")
        self.assertEqual(res_403.http_status, 403)
        self.assertIsNone(res_403.price)
        self.assertIsNone(res_403.in_stock)

        # Tier 1 returns 200 without price; Tier 2 Playwright supplies price & stock
        client_200 = AsyncMock()
        client_200.stream = MagicMock(
            return_value=_make_stream_cm(
                200,
                b"<html><head><title>SPA</title></head><body><div id='app'></div></body></html>",
                {"etag": '"v1"'},
            )
        )
        cm_200 = AsyncMock()
        cm_200.__aenter__.return_value = client_200
        cm_200.__aexit__.return_value = False

        rendered = (
            "<html><head>"
            "<meta property='product:price:amount' content='19990'>"
            "<meta property='product:price:currency' content='HUF'>"
            "<meta property='product:availability' content='in stock'>"
            "</head><body><h1>SPA Product</h1></body></html>"
        )
        with patch("socket.getaddrinfo", return_value=public_dns), patch(
            "httpx.AsyncClient", return_value=cm_200
        ), patch(
            "price_tracker.fetcher._fetch_playwright",
            new=AsyncMock(return_value=(rendered, "SPA", "https://shop.example.com/p2")),
        ):
            res_spa = asyncio.run(
                check_url("https://shop.example.com/p2", respect_robots=False, use_browser=True)
            )
        self.assertEqual(res_spa.status, "ok")
        self.assertEqual(res_spa.fetch_method, "playwright")
        self.assertEqual(res_spa.price, 19990.0)
        self.assertEqual(res_spa.price_int, 19990)
        self.assertEqual(res_spa.currency, "HUF")
        self.assertIs(res_spa.in_stock, True)
        self.assertEqual(res_spa.etag, '"v1"')

        # shutdown() works cleanly
        asyncio.run(shutdown())

    def test_check_urls_batch_and_limit(self) -> None:
        res_list = asyncio.run(
            check_urls(["http://127.0.0.1:3000", "https://arukereso.hu/item"])
        )
        self.assertEqual(len(res_list), 2)
        self.assertEqual(res_list[0].status, "error")
        self.assertEqual(res_list[1].status, "blocked_robots")

        with self.assertRaises(ValueError):
            asyncio.run(check_urls([f"http://127.0.0.1:{8000+i}" for i in range(21)]))


if __name__ == "__main__":
    unittest.main()
