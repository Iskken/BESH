from __future__ import annotations

import re
import asyncio
import logging
from datetime import datetime, timezone
from urllib.parse import urlparse
import httpx

from price_tracker.models import CouponInfo, StoreProgramInfo, CouponCheckSummary, CouponStatus, ProgramType
from price_tracker.coupon_planner import plan_coupon_queries
from price_tracker import api_fallback

logger = logging.getLogger(__name__)

FALSE_POSITIVE_CODES = {
    "HTML", "HTTPS", "HTTP", "JSON", "UTF8", "HUF", "EUR", "USD", "GBP",
    "FREE", "NULL", "NONE", "TRUE", "FALSE", "CODE", "PROMO", "KUPON",
    "VISA", "MASTERCARD", "GIFTCARD", "CART", "CHECKOUT", "SHOP", "STORE",
    "HOME", "SEARCH", "MENU", "CONTACT", "ABOUT", "TERMS", "PRIVACY",
    "S26", "S24", "S23", "S22", "512GB", "256GB", "128GB", "64GB",
    "12GB", "8GB", "16GB", "32GB",
    "ALZA", "EMAG", "AQUA", "PEPITA", "SAMSUNG", "APPLE", "GARMIN", "ULTRA",
    "BLACK", "PRO", "MAX", "PLUS", "HUNGARY", "BUDAPEST", "EU", "HU", "EN",
    "OKOSORA", "TELEFON", "MOBIL",
}

PROMO_TRIGGERS = [
    "kuponkód", "kupon kód", "promóciós kód", "kedvezménykód",
    "voucher", "promo code", "coupon code", "use code", "code:", "kód:",
]

_DELIM_CODE_RE = re.compile(
    r'(?:kuponkód|kupon\s+kód|promóciós\s+kód|kedvezménykód|promo\s+code|coupon\s+code|use\s+code|voucher|code|kód)\s*[:=\-–]+\s*([A-Z0-9][A-Z0-9_-]{3,23})',
    re.IGNORECASE,
)
_TOKEN_CODE_RE = re.compile(r'\b([A-Z0-9][A-Z0-9_-]{3,23})\b')


def extract_coupons_from_text(text: str, source_url: str | None = None) -> list[CouponInfo]:
    if not text:
        return []

    coupons: list[CouponInfo] = []
    seen_codes: set[str] = set()

    lines = text.splitlines()
    for line in lines:
        lower_line = line.lower()
        has_trigger = any(trig in lower_line for trig in PROMO_TRIGGERS)
        if not has_trigger:
            continue

        candidates: list[tuple[str, bool]] = [
            (m, True) for m in _DELIM_CODE_RE.findall(line)
        ]
        for m in _TOKEN_CODE_RE.findall(line):
            candidates.append((m, False))

        for code, from_delim in candidates:
            upper_code = code.upper()
            if upper_code in FALSE_POSITIVE_CODES or upper_code in seen_codes:
                continue
            if not any(ch.isalpha() for ch in upper_code):
                continue

            has_digit = any(ch.isdigit() for ch in upper_code)
            if from_delim:
                if not has_digit and code != upper_code:
                    continue
            else:
                if not has_digit:
                    continue

            if re.search(r'\d+(?:GB|TB|MAH|HZ|MP)$', upper_code):
                continue

            discount_text = None
            disc_match = re.search(r'(\d+(?:\s*\d+)*(?:\.\d+)?\s*(?:%|Ft|HUF|USD|EUR|% kedvezmény))', line, re.IGNORECASE)
            if disc_match:
                discount_text = disc_match.group(1).strip()

            min_spend = None
            min_match = re.search(r'(?:min\.?|minimum|felett|from)\s*[:\s]*(\d[\d\s\.\,]*)\s*(?:Ft|HUF|HUF-tól|Ft-tól)', line, re.IGNORECASE)
            if min_match:
                raw_min = re.sub(r'[^\d]', '', min_match.group(1))
                if raw_min:
                    try:
                        min_spend = float(raw_min)
                    except ValueError:
                        pass

            expires_at = None
            date_match = re.search(r'(?:érvényes|expires|until|lezárul)[:\s]*(\d{4}[-./]\d{1,2}[-./]\d{1,2})', line, re.IGNORECASE)
            if date_match:
                expires_at = date_match.group(1).replace('.', '-').replace('/', '-')

            seen_codes.add(upper_code)
            coupons.append(CouponInfo(
                code=upper_code,
                discount_text=discount_text,
                min_spend=min_spend,
                expires_at=expires_at,
                source_url=source_url,
                raw_snippet=line.strip()[:300],
                status="found_unverified",
                active=True,
            ))

    return coupons


def extract_programs_from_results(host: str, results: list[dict]) -> list[StoreProgramInfo]:
    programs: list[StoreProgramInfo] = []
    seen_names: set[str] = set()
    seen_urls: set[str] = set()

    clean_host = host.lower().split(":")[0].removeprefix("www.")

    for item in results:
        link = (item.get("link") or item.get("url") or "").strip()
        if not link:
            continue
        title = item.get("title") or ""
        snippet = item.get("snippet") or item.get("description") or ""

        parsed_link = urlparse(link)
        link_host = (parsed_link.hostname or "").lower().removeprefix("www.")

        is_official_domain = bool(link_host) and (
            link_host == clean_host or link_host.endswith("." + clean_host)
        )
        if not is_official_domain:
            continue

        combined = f"{title} {snippet}".lower()
        prog_type: ProgramType = "other"
        name = "Store Program"

        if any(kw in combined for kw in ["alzaplus", "alza benefit", "genius", "mediamarkt club", "pepita+", "vip", "hűségprogram", "loyalty", "klub", "benefit"]):
            prog_type = "loyalty_club"
            if "alzaplus" in combined:
                name = "AlzaPlus+"
            elif "alza benefit" in combined or ("benefit" in combined and "alza" in link_host) or ("benefit" in link.lower() and "alza" in link_host):
                name = "Alza Benefit"
            elif "genius" in combined:
                name = "eMAG Genius"
            elif "mediamarkt club" in combined or ("mediamarkt" in combined and "club" in combined):
                name = "MediaMarkt Club"
            elif "pepita+" in combined or ("pepita" in combined and "+" in combined):
                name = "Pepita+"
            else:
                name = title[:40].strip() or "Store Loyalty Club"
        elif any(kw in combined for kw in ["hírlevél", "newsletter", "feliratkozás"]):
            prog_type = "newsletter"
            name = "Newsletter Discount"
        elif any(kw in combined for kw in ["diák", "student", "unidays"]):
            prog_type = "student"
            name = "Student Discount"
        elif any(kw in combined for kw in ["első vásárlás", "first order", "welcome"]):
            prog_type = "first_order"
            name = "First Order Discount"
        elif any(kw in combined for kw in ["alkalmazás", "app", "mobilapp"]):
            prog_type = "app_only"
            name = "App-Only Discount"
        elif any(kw in combined for kw in ["pénzvisszatérítés", "cashback"]):
            prog_type = "cashback"
            name = "Cashback Program"
        else:
            if any(p in link.lower() for p in ("club", "loyalty", "huseg", "benefit")):
                prog_type = "loyalty_club"
                if "benefit" in link.lower() and "alza" in link_host:
                    name = "Alza Benefit"
                else:
                    name = title[:40].strip() or "Loyalty Program"
            else:
                continue

        name_key = name.lower()
        if name_key in seen_names or link in seen_urls:
            continue
        seen_names.add(name_key)
        seen_urls.add(link)

        programs.append(StoreProgramInfo(
            name=name,
            program_type=prog_type,
            benefit_text=snippet[:200] or title,
            official_url=link,
            active=True,
            checked_note="Discovered via search",
        ))

    return programs


async def _try_verify_coupon_in_cart(product_url: str, code: str, product_price: float | None) -> tuple[CouponStatus, float | None, str]:
    return ("found_unverified", None, "Could not auto-verify in guest cart")


async def verify_coupons_and_programs(
    coupons: list[CouponInfo],
    programs: list[StoreProgramInfo],
    *,
    product_price: float | None = None,
    product_url: str | None = None,
    verify_in_cart: bool = False,
) -> tuple[list[CouponInfo], list[StoreProgramInfo]]:
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    for coupon in coupons:
        if coupon.expires_at:
            try:
                exp_clean = coupon.expires_at.strip()
                if exp_clean < today_str:
                    coupon.status = "expired"
                    coupon.active = False
                    coupon.checked_note = f"Expired on {coupon.expires_at} — auto-disabled"
                    continue
            except Exception:
                pass

        if coupon.min_spend is not None and product_price is not None:
            if product_price < coupon.min_spend:
                coupon.status = "not_applicable"
                coupon.active = False
                coupon.checked_note = f"Min spend {int(coupon.min_spend)} exceeds item price {int(product_price)} — auto-disabled"
                continue

        if verify_in_cart and product_url and coupon.active:
            status, disc_price, note = await _try_verify_coupon_in_cart(product_url, coupon.code, product_price)
            coupon.status = status
            coupon.discounted_price = disc_price
            coupon.checked_note = note
            if status in ("rejected", "expired", "not_applicable", "requires_account"):
                if status in ("rejected", "expired", "not_applicable"):
                    coupon.active = False

    async with httpx.AsyncClient(timeout=5.0, follow_redirects=True) as client:
        for prog in programs:
            if not prog.official_url:
                continue
            try:
                resp = await client.head(prog.official_url)
                if resp.status_code < 400:
                    prog.checked_note = f"Verified HTTP {resp.status_code}"
                elif resp.status_code in (404, 410):
                    prog.active = False
                    prog.checked_note = f"Program page returned HTTP {resp.status_code} — auto-disabled"
                elif resp.status_code in (403, 429, 503):
                    prog.checked_note = f"Anti-bot / challenge (HTTP {resp.status_code})"
                else:
                    prog.checked_note = f"Verification returned HTTP {resp.status_code}"
            except Exception as e:
                prog.checked_note = f"Verification check skipped ({e.__class__.__name__})"

    return coupons, programs


async def discover_coupons_and_programs(
    url: str,
    *,
    title: str | None = None,
    product_price: float | None = None,
    page_html: str | None = None,
    verify_in_cart: bool = False,
) -> CouponCheckSummary:
    parsed = urlparse(url)
    host = parsed.netloc or parsed.path
    if not host:
        host = url

    retailer = host.removeprefix("www.").split(".")[0].capitalize()

    plan = await plan_coupon_queries(url, title)
    all_queries = plan.coupon_queries + plan.program_queries

    # Run queries concurrently via asyncio.gather and serpapi_search_raw
    tasks = [api_fallback.serpapi_search_raw(q, host) for q in all_queries]
    serp_responses = await asyncio.gather(*tasks, return_exceptions=True)

    all_serp_results: list[dict] = []
    for resp in serp_responses:
        if isinstance(resp, dict) and "organic_results" in resp:
            for item in resp["organic_results"]:
                all_serp_results.append({
                    "title": item.get("title"),
                    "link": item.get("link"),
                    "snippet": item.get("snippet"),
                })

    extracted_coupons: list[CouponInfo] = []
    if page_html:
        clean_html = re.sub(r'<(script|style).*?>.*?</\1>', '', page_html, flags=re.DOTALL | re.IGNORECASE)
        plain_text = re.sub(r'<[^>]+>', ' ', clean_html)
        extracted_coupons.extend(extract_coupons_from_text(plain_text, source_url=url))

    for item in all_serp_results:
        snippet_text = f"{item.get('title', '')} {item.get('snippet', '')}"
        link = item.get('link')
        extracted_coupons.extend(extract_coupons_from_text(snippet_text, source_url=link))

    extracted_programs = extract_programs_from_results(host, all_serp_results)

    unique_coupons: dict[str, CouponInfo] = {}
    for c in extracted_coupons:
        if c.code not in unique_coupons:
            unique_coupons[c.code] = c

    final_coupons, final_programs = await verify_coupons_and_programs(
        list(unique_coupons.values()),
        extracted_programs,
        product_price=product_price,
        product_url=url,
        verify_in_cart=verify_in_cart,
    )

    warnings: list[str] = []
    if not final_coupons and not final_programs:
        warnings.append("No active coupons or store programs discovered.")

    return CouponCheckSummary(
        url=url,
        retailer=retailer,
        queries=all_queries,
        coupons=final_coupons,
        programs=final_programs,
        warnings=warnings,
    )
