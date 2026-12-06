from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timezone
from urllib.parse import urlparse

from . import fetcher
from .models import Availability, FieldEvidence, PriceCheckResult, availability_to_in_stock
from .api_fallback import fetch_via_api_fallback, NEVER_FETCH_HOSTS
from .coupons import discover_coupons_and_programs

logger = logging.getLogger(__name__)

MAX_BATCH_URLS = 20
BATCH_CONCURRENCY = 4


def _retailer_from_url(url: str) -> str:
    try:
        host = urlparse(url).hostname or ""
        host = host.lower().strip()
        if host.startswith("www."):
            host = host[4:]
        return host or url
    except Exception:
        return url


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


async def check_url(
    url: str,
    *,
    use_browser: bool = True,
    respect_robots: bool = True,
    use_api_fallback: bool = True,
    known_title: str | None = None,
    check_coupons: bool = False,
    verify_coupons_in_cart: bool = False,
) -> PriceCheckResult:
    """Check a single product URL and return a PriceCheckResult. Never raises."""
    t0 = time.monotonic()
    retailer = _retailer_from_url(url)

    try:
        outcome = await fetcher.fetch_and_extract(
            url,
            use_browser=use_browser,
            respect_robots=respect_robots,
        )
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        ext = outcome.extraction
        price = ext.price if ext is not None else None
        currency = ext.currency if ext is not None else None
        availability: Availability = ext.availability if ext is not None else "unknown"
        shipping = ext.shipping if ext is not None else None
        title = ext.title if ext is not None else None
        canonical_url = ext.canonical_url if ext is not None else None
        price_ev = ext.price_evidence if ext is not None else FieldEvidence()
        stock_ev = ext.stock_evidence if ext is not None else FieldEvidence()

        # Guarantee no price or stock leaks on blocked/failed statuses.
        if outcome.status in ("blocked_antibot", "blocked_robots", "not_found", "timeout", "error"):
            price = None
            currency = None
            availability = "unknown"
            shipping = None
            price_ev = FieldEvidence()
            stock_ev = FieldEvidence()

        # API Fallback check
        host = urlparse(url).hostname or ""
        host_clean = host.lower().removeprefix("www.")
        is_never_fetch = host_clean in NEVER_FETCH_HOSTS
        
        # Condition: use_api_fallback is True, URL is not never-fetch, direct Tier 1/2 is NOT HTTP 404/410 not_found and not error when http_status is None
        is_404_410 = outcome.http_status in (404, 410) or outcome.status == "not_found"
        is_error_no_status = outcome.status == "error" and outcome.http_status is None
        should_fallback = (
            use_api_fallback
            and not is_never_fetch
            and not is_404_410
            and not is_error_no_status
            and (
                outcome.status in ("blocked_antibot", "blocked_robots", "timeout", "no_product_data")
                or price is None
            )
        )

        prev_status = outcome.status
        prev_err = outcome.error_detail

        if should_fallback:
            fb = await fetch_via_api_fallback(outcome.final_url or url, known_title=known_title or title)
            if fb is not None and (fb.price is not None or fb.availability != "unknown"):
                if price is None and fb.price is not None:
                    price = fb.price
                    currency = fb.currency or currency
                    price_ev = fb.price_evidence
                if availability == "unknown" and fb.availability != "unknown":
                    availability = fb.availability
                    in_stock = fb.in_stock
                    stock_ev = fb.stock_evidence
                if shipping is None and fb.shipping is not None:
                    shipping = fb.shipping
                if title is None and fb.title is not None:
                    title = fb.title

                outcome.status = "ok"
                outcome.fetch_method = "api_fallback"  # type: ignore[assignment]
                err_str = f": {prev_err}" if prev_err else ""
                outcome.warnings.append(
                    f"Direct fetch failed ({prev_status}{err_str}); recovered via {fb.provider} rich snippet."
                )

        price_int = round(price) if price is not None else None
        if availability == "unknown":
            in_stock = availability_to_in_stock(availability)
        else:
            in_stock = availability_to_in_stock(availability)

        # Coupon & Program Discovery
        coupons = []
        programs = []
        coupon_queries = []
        if check_coupons:
            try:
                # Check SSRF / valid scheme guard first
                parsed_u = urlparse(url)
                if parsed_u.scheme in ("http", "https"):
                    summary = await discover_coupons_and_programs(
                        outcome.final_url or url,
                        title=known_title or title,
                        product_price=price,
                        page_html=outcome.raw_html,
                        verify_in_cart=verify_coupons_in_cart,
                    )
                    coupons = summary.coupons
                    programs = summary.programs
                    coupon_queries = summary.queries
                    if summary.warnings:
                        outcome.warnings.extend(summary.warnings)
            except Exception as e:
                logger.warning(f"Coupon discovery failed for {url}: {e}")

        final_retailer = _retailer_from_url(outcome.final_url) if outcome.final_url else retailer

        return PriceCheckResult(
            url=url,
            final_url=outcome.final_url,
            canonical_url=canonical_url,
            retailer=final_retailer,
            title=title,
            status=outcome.status,
            http_status=outcome.http_status,
            fetch_method=outcome.fetch_method,  # type: ignore[arg-type]
            elapsed_ms=elapsed_ms,
            price=price,
            price_int=price_int,
            currency=currency,
            in_stock=in_stock,
            availability=availability,
            shipping=shipping,
            price_evidence=price_ev,
            stock_evidence=stock_ev,
            warnings=outcome.warnings,
            error_detail=outcome.error_detail,
            etag=outcome.etag,
            last_modified=outcome.last_modified,
            checked_at=_utc_now_iso(),
            coupons=coupons,
            programs=programs,
            coupon_queries=coupon_queries,
        )
    except Exception as exc:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return PriceCheckResult(
            url=url,
            final_url=url,
            retailer=retailer,
            status="error",
            fetch_method="none",
            elapsed_ms=elapsed_ms,
            error_detail=f"{type(exc).__name__}: {exc}",
            checked_at=_utc_now_iso(),
        )


async def check_urls(urls: list[str], **kw) -> list[PriceCheckResult]:
    """Check up to 20 URLs with concurrency 4, preserving input order."""
    if len(urls) > MAX_BATCH_URLS:
        raise ValueError(f"Maximum {MAX_BATCH_URLS} URLs allowed per batch, got {len(urls)}")

    sem = asyncio.Semaphore(BATCH_CONCURRENCY)

    async def _run_one(u: str) -> PriceCheckResult:
        async with sem:
            return await check_url(u, **kw)

    return list(await asyncio.gather(*(_run_one(u) for u in urls)))


async def shutdown() -> None:
    """Cleanly close the shared Playwright browser/runtime."""
    await fetcher.shutdown()
