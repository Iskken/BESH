import re
import httpx
from urllib.parse import urlparse, unquote
from dataclasses import dataclass
from typing import Any

from price_tracker.config import get_setting
from price_tracker.models import Availability, FieldEvidence
from price_tracker.money import parse_price, normalize_currency
from price_tracker.stock import normalize_availability

@dataclass
class ApiFallbackData:
    price: float | None
    currency: str | None
    availability: Availability
    in_stock: bool | None
    shipping: float | None
    title: str | None
    price_evidence: FieldEvidence
    stock_evidence: FieldEvidence
    provider: str
    matched_url: str

_dataforseo_unverified = False

NEVER_FETCH_HOSTS = {"arukereso.hu", "argep.hu", "themacindex.com"}

def _extract_product_tokens(url: str, known_title: str | None) -> list[str]:
    parsed = urlparse(url)
    host = parsed.hostname.lower().removeprefix("www.") if parsed.hostname else ""
    path_query = f"{parsed.path} {parsed.query}"

    # 1. Product IDs (strict, positive numbers/codes, NO leading minus)
    id_patterns = [
        r'\b[dtp]\d{5,}\b',
        r'/pd/([A-Z0-9]{5,})',
        r'\b\d{3}-\d{4,6}-\d{2}\b',
        r'\b\d{3}-\d{5,}\b',
    ]
    id_tokens = []
    for pat in id_patterns:
        matches = re.findall(pat, path_query, re.IGNORECASE)
        for m in matches:
            if isinstance(m, tuple):
                for sub in m:
                    cleaned_sub = sub.strip("-_")
                    if cleaned_sub and len(cleaned_sub) >= 2:
                        id_tokens.append(cleaned_sub)
            elif m:
                cleaned_m = str(m).strip("-_")
                if cleaned_m and len(cleaned_m) >= 2:
                    id_tokens.append(cleaned_m)

    # 2. Slug & Title words (put first)
    ignore_segments = {'en', 'hu', 'ro', 'cz', 'pl', 'de', 'at', 'uk', 'product', 'shop', 'termek', 'htm', 'html', 'p', 'okosorak', 'aktivitasmerok'}
    
    slug_source = unquote(parsed.path)
    path_parts = re.split(r'[-_./]+', slug_source)
    slug_tokens = []
    for part in path_parts:
        part_clean = part.lower().strip("-_")
        # Allow length >= 2 or digits like "3"
        if part_clean and part_clean not in ignore_segments and (len(part_clean) >= 2 or part_clean.isdigit()):
            slug_tokens.append(part_clean)

    title_tokens = []
    if known_title:
        title_words = re.findall(r'[A-Za-z0-9\-]+', known_title)
        for w in title_words:
            w_clean = w.lower().strip("-_")
            if w_clean and w_clean not in ignore_segments and (len(w_clean) >= 2 or w_clean.isdigit()):
                title_tokens.append(w_clean)

    # Combine: Title words + Slug words first, then product IDs at the end
    raw_tokens = title_tokens + slug_tokens + id_tokens

    seen = set()
    unique_tokens = []
    for t in raw_tokens:
        # NEVER emit any token starting with -
        t_clean = t.strip("-_")
        if t_clean and not t_clean.startswith("-") and t_clean not in seen:
            seen.add(t_clean)
            unique_tokens.append(t_clean)

    return unique_tokens[:10]

def _get_geo_params(host: str) -> dict[str, str]:
    if host.endswith(".hu") or "/hu/" in host:
        return {"location": "Hungary", "gl": "hu", "hl": "hu", "domain": "google.hu"}
    elif host.endswith(".ro"):
        return {"location": "Romania", "gl": "ro", "hl": "ro", "domain": "google.ro"}
    elif host.endswith(".cz"):
        return {"location": "Czechia", "gl": "cs", "hl": "cs", "domain": "google.cz"}
    elif host.endswith(".pl"):
        return {"location": "Poland", "gl": "pl", "hl": "pl", "domain": "google.pl"}
    elif host.endswith(".de") or host.endswith(".at"):
        return {"location": "Germany", "gl": "de", "hl": "de", "domain": "google.de"}
    elif host.endswith(".co.uk") or host.endswith(".uk"):
        return {"location": "United Kingdom", "gl": "uk", "hl": "en", "domain": "google.co.uk"}
    return {"location": "United States", "gl": "us", "hl": "en", "domain": "google.com"}

def parse_serpapi_response(url: str, known_title: str | None, data: dict[str, Any], provider: str = "serpapi") -> ApiFallbackData | None:
    parsed_target = urlparse(url)
    target_host = parsed_target.hostname.lower().removeprefix("www.") if parsed_target.hostname else ""
    if target_host in NEVER_FETCH_HOSTS:
        return None

    target_path = parsed_target.path.rstrip('/')
    target_ids = set(re.findall(r'(?:\b[dtp]\d{5,}\b|-?[0-9]{5,}|[A-Z0-9]{5,})', url, re.IGNORECASE))

    organic_results = data.get("organic_results", [])
    
    # Score/sort organic results to prefer exact path or shared product ID FIRST
    scored_results = []
    for res in organic_results:
        res_link = res.get("link", "")
        if not res_link:
            continue
        parsed_res = urlparse(res_link)
        res_host = parsed_res.hostname.lower().removeprefix("www.") if parsed_res.hostname else ""

        if res_host != target_host:
            if res_host != f"www.{target_host}" and target_host != f"www.{res_host}":
                continue

        res_path = parsed_res.path.lower()
        noise_paths = {"/velemenyek", "/reviews", "/kereses", "/kereso", "/search"}
        if any(noise in res_path for noise in noise_paths):
            continue

        res_path_stripped = parsed_res.path.rstrip('/')
        path_match = (res_path_stripped == target_path and target_path != "")
        
        res_ids = set(re.findall(r'(?:\b[dtp]\d{5,}\b|-?[0-9]{5,}|[A-Z0-9]{5,})', res_link, re.IGNORECASE))
        id_match = bool(target_ids and res_ids and (target_ids & res_ids))

        target_tokens = set(_extract_product_tokens(url, known_title))
        res_tokens = set(_extract_product_tokens(res_link, res.get("title")))
        overlap = len(target_tokens & res_tokens) / max(1, len(target_tokens))
        token_match = overlap >= 0.5

        if not (path_match or id_match or token_match):
            continue

        # Scoring: exact path match = 3, id match = 2, token overlap = 1 + overlap
        score = 0
        if path_match:
            score += 30
        if id_match:
            score += 20
        score += int(overlap * 10)

        scored_results.append((score, res))

    # Sort descending by score
    scored_results.sort(key=lambda x: x[0], reverse=True)

    for score, res in scored_results:
        res_link = res.get("link", "")
        rich_snippet = res.get("rich_snippet") or {}
        top_ext = (rich_snippet.get("top") or {}).get("extensions") or []
        bottom_ext = (rich_snippet.get("bottom") or {}).get("extensions") or []
        extensions = top_ext + bottom_ext
        if not extensions:
            extensions = res.get("extensions") or []

        detected = rich_snippet.get("detected_extensions") or {}

        price = None
        currency = None
        shipping = None
        availability: Availability = "unknown"
        in_stock = None
        price_evidence = FieldEvidence(source=f"{provider}:rich_snippet", confidence="medium", raw_value=None)
        stock_evidence = FieldEvidence(source=f"{provider}:rich_snippet", confidence="medium", raw_value=None)

        found_price_raw = None
        found_stock_raw = None

        currency_markers = ["ft", "huf", "forint", "€", "eur", "$", "usd", "£", "gbp", "kč", "kc", "czk", "zł", "zl", "pln", "lei", "ron"]

        for ext in extensions:
            if not isinstance(ext, str):
                continue
            ext_lower = ext.lower()

            if any(term in ext_lower for term in ["visszaküld", "napig", "return"]):
                continue

            if any(term in ext_lower for term in ["szállítás", "szallitas", "delivery", "shipping"]):
                if any(free in ext_lower for free in ["ingyenes", "free"]):
                    shipping = 0.0
                else:
                    shipping_pr, _ = parse_price(ext)
                    if shipping_pr is not None:
                        shipping = shipping_pr
                continue

            avail, inst = normalize_availability(ext)
            if avail != "unknown":
                availability = avail
                in_stock = inst
                found_stock_raw = ext
                continue

            has_curr_marker = any(marker in ext_lower for marker in currency_markers)
            if has_curr_marker:
                price_val, currency_code = parse_price(ext)
                if price_val is not None and currency_code is not None and price is None:
                    price = price_val
                    currency = currency_code
                    found_price_raw = ext

        if price is None and detected.get("price") is not None:
            det_p = detected.get("price")
            if isinstance(det_p, (int, float)):
                price = float(det_p)
                currency = detected.get("currency")
                found_price_raw = str(det_p)

        if price is None and availability == "unknown":
            continue

        if found_price_raw is not None:
            price_evidence.raw_value = found_price_raw

        if found_stock_raw is not None:
            stock_evidence.raw_value = found_stock_raw
            stock_evidence.confidence = "medium"
        else:
            stock_evidence = FieldEvidence(source="none", confidence="none", raw_value=None)

        return ApiFallbackData(
            price=price,
            currency=currency,
            availability=availability,
            in_stock=in_stock,
            shipping=shipping,
            title=res.get("title"),
            price_evidence=price_evidence,
            stock_evidence=stock_evidence,
            provider=provider,
            matched_url=res_link
        )

    return None

async def serpapi_search_raw(query: str, host: str) -> dict[str, Any] | None:
    """Run a raw SerpApi search query using geo params for the given host."""
    api_key = get_setting("SERPAPI_API_KEY")
    if not api_key:
        return None
    geo = _get_geo_params(host)
    params = {
        "engine": "google",
        "q": query,
        "gl": geo["gl"],
        "hl": geo["hl"],
        "google_domain": geo["domain"],
        "api_key": api_key,
    }
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.get("https://serpapi.com/search.json", params=params)
            if resp.status_code == 200:
                return resp.json()
    except Exception as e:
        import logging
        logging.getLogger(__name__).warning(f"serpapi_search_raw failed for '{query}': {e!r}")
    return None


async def fetch_via_api_fallback(url: str, known_title: str | None = None) -> ApiFallbackData | None:
    global _dataforseo_unverified
    parsed = urlparse(url)
    host = parsed.hostname.lower().removeprefix("www.") if parsed.hostname else ""
    if host in NEVER_FETCH_HOSTS:
        return None

    da_login = get_setting("DATAFORSEO_LOGIN")
    da_pass = get_setting("DATAFORSEO_PASSWORD")
    serp_key = get_setting("SERPAPI_API_KEY")

    if not serp_key and not (da_login and da_pass):
        return None

    tokens = _extract_product_tokens(url, known_title)
    query = f"{host} {' '.join(tokens)}"
    geo = _get_geo_params(host)

    if da_login and da_pass and not _dataforseo_unverified:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    "https://api.dataforseo.com/v3/serp/google/organic/live/advanced",
                    auth=(da_login, da_pass),
                    json=[{
                        "keyword": query,
                        "location_name": geo["location"],
                        "language_code": geo["hl"],
                        "depth": 5
                    }]
                )
                if resp.status_code == 200:
                    data = resp.json()
                    tasks = data.get("tasks", [])
                    status_code = data.get("status_code")
                    is_unverified = (status_code == 40104) or (tasks and tasks[0].get("status_code") == 40104)
                    if is_unverified:
                        _dataforseo_unverified = True
                    else:
                        items = []
                        if tasks and tasks[0].get("result"):
                            for res_item in tasks[0]["result"][0].get("items", []):
                                if res_item.get("type") == "organic":
                                    items.append({
                                        "link": res_item.get("url"),
                                        "title": res_item.get("title"),
                                        "rich_snippet": res_item.get("rich_snippet", {})
                                    })
                        parsed_da = parse_serpapi_response(url, known_title, {"organic_results": items}, provider="dataforseo")
                        if parsed_da:
                            return parsed_da
        except Exception as e:
            import logging
            logging.getLogger(__name__).warning(f"DataForSEO fallback failed for '{query}': {e!r}")

    if serp_key:
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                params = {
                    "engine": "google",
                    "q": query,
                    "gl": geo["gl"],
                    "hl": geo["hl"],
                    "google_domain": geo["domain"],
                    "api_key": serp_key
                }
                resp = await client.get("https://serpapi.com/search.json", params=params)
                if resp.status_code == 200:
                    data = resp.json()
                    parsed_serp = parse_serpapi_response(url, known_title, data, provider="serpapi")
                    if parsed_serp:
                        return parsed_serp
        except Exception as e:
            import logging
            logging.getLogger(__name__).warning(f"SerpApi fallback failed for '{query}': {e!r}")

    return None
