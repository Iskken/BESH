from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup, Tag

from .models import Availability, FieldEvidence
from .money import normalize_currency, parse_price
from .stock import normalize_availability

_CHALLENGE_TITLE_RE = re.compile(
    r"just a moment|checking your browser|are you a robot|robot or human|"
    r"access denied|attention required|ddos-guard|verify you are human|"
    r"human verification|bot check|security check",
    re.IGNORECASE,
)

_CHALLENGE_VISIBLE_RE = re.compile(
    r"just a moment|checking your browser|are you a robot|robot or human|"
    r"access denied|verify you are human|enable javascript and cookies to continue|"
    r"please stand by, while we are checking",
    re.IGNORECASE,
)

_CHALLENGE_MARKER_RE = re.compile(
    r"cf-chl-opt|_cf_chl_opt|cf-challenge|/cdn-cgi/challenge-platform/h/|"
    r"geo\.captcha-delivery\.com|_pxcaptcha|px-captcha|ddos-guard",
    re.IGNORECASE,
)

CHALLENGE_RE = _CHALLENGE_TITLE_RE

_STRIP_CLASS_ID_RE = re.compile(
    r"(?:related|recommend|upsell|carousel|old-price|was-price|cross-sell)",
    re.IGNORECASE,
)
_DOM_PRICE_ATTR_RE = re.compile(r"price", re.IGNORECASE)
_DOM_STOCK_ATTR_RE = re.compile(r"(?:stock|availab|keszlet|raktar)", re.IGNORECASE)


@dataclass
class ExtractionResult:
    title: str | None = None
    canonical_url: str | None = None
    price: float | None = None
    currency: str | None = None
    availability: Availability = "unknown"
    shipping: float | None = None
    price_evidence: FieldEvidence = field(default_factory=FieldEvidence)
    stock_evidence: FieldEvidence = field(default_factory=FieldEvidence)
    warnings: list[str] = field(default_factory=list)
    is_challenge: bool = False


def is_challenge_html(html: str, title: str | None = None) -> bool:
    """Detect anti-bot / CAPTCHA challenge interstitial pages."""
    if title and _CHALLENGE_TITLE_RE.search(title):
        return True
    if not html:
        return False
    if _CHALLENGE_MARKER_RE.search(html):
        return True
    # Strip script/style blocks and HTML tags so embedded reCAPTCHA configs,
    # form field names/classes (e.g. name="captcha"), and passive JS beacons do
    # not trigger false positives on legitimate product pages.
    stripped = re.sub(
        r"<(script|style)\b[^>]*>.*?</\1>",
        " ",
        html,
        flags=re.IGNORECASE | re.DOTALL,
    )
    visible = re.sub(r"<[^>]+>", " ", stripped)
    return bool(_CHALLENGE_VISIBLE_RE.search(visible))


def _clean_text(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        value = str(value)
    cleaned = re.sub(r"\s+", " ", value).strip()
    return cleaned or None


def _abs_http_url(href: str | None, base_url: str) -> str | None:
    if not href or not isinstance(href, str):
        return None
    try:
        resolved = urljoin(base_url, href.strip())
        parsed = urlparse(resolved)
        if parsed.scheme in ("http", "https") and parsed.netloc:
            return resolved
    except Exception:
        return None
    return None


def _url_match_score(offer_url: str | None, page_url: str | None) -> int:
    """Return 2 for exact path+query match, 1 for path match (offer has no query), else 0."""
    if not offer_url or not page_url:
        return 0
    a = offer_url.strip().rstrip("/")
    b = page_url.strip().rstrip("/")
    if a == b:
        return 2
    pa, pb = urlparse(a), urlparse(b)
    if pa.netloc.lower() != pb.netloc.lower():
        return 0
    if pa.path.rstrip("/") != pb.path.rstrip("/"):
        return 0
    if pa.query == pb.query:
        return 2
    if not pa.query:
        return 1
    return 0


def _node_types(node: dict[str, Any]) -> list[str]:
    t = node.get("@type")
    if isinstance(t, str):
        items = [t]
    elif isinstance(t, list):
        items = [x for x in t if isinstance(x, str)]
    else:
        return []
    out: list[str] = []
    for item in items:
        short = re.sub(r"^https?://schema\.org/", "", item.strip(), flags=re.IGNORECASE)
        out.append(short.lower())
    return out


def _flatten_jsonld(data: Any, nodes: list[dict[str, Any]]) -> None:
    if isinstance(data, list):
        for item in data:
            _flatten_jsonld(item, nodes)
    elif isinstance(data, dict):
        nodes.append(data)
        graph = data.get("@graph")
        if graph is not None:
            _flatten_jsonld(graph, nodes)


def _resolve_ref(val: Any, id_map: dict[str, dict[str, Any]]) -> Any:
    if isinstance(val, dict) and set(val.keys()) == {"@id"}:
        ref = val.get("@id")
        if isinstance(ref, str) and ref in id_map:
            return id_map[ref]
    if isinstance(val, str) and val in id_map:
        return id_map[val]
    return val


def _extract_offer_price(
    offer: dict[str, Any],
) -> tuple[float | None, str | None, str | None]:
    """Return (price, currency, raw_value) from an Offer or AggregateOffer."""
    offer_cur = normalize_currency(
        offer.get("priceCurrency") if isinstance(offer.get("priceCurrency"), str) else None
    )

    for key in ("price", "lowPrice"):
        if key in offer and offer[key] is not None:
            raw = offer[key]
            val, cur = parse_price(raw, default_currency=offer_cur)
            if val is not None:
                return (val, cur or offer_cur, str(raw))

    spec = offer.get("priceSpecification")
    specs = spec if isinstance(spec, list) else ([spec] if isinstance(spec, dict) else [])
    for s in specs:
        if not isinstance(s, dict):
            continue
        spec_cur = normalize_currency(
            s.get("priceCurrency") if isinstance(s.get("priceCurrency"), str) else offer_cur
        )
        for key in ("price", "minPrice"):
            if key in s and s[key] is not None:
                raw = s[key]
                val, cur = parse_price(raw, default_currency=spec_cur or offer_cur)
                if val is not None:
                    return (val, cur or spec_cur or offer_cur, str(raw))

    return (None, offer_cur, None)


def _extract_shipping(
    offer: dict[str, Any] | None, currency: str | None
) -> float | None:
    if not offer:
        return None
    details = offer.get("shippingDetails")
    items = details if isinstance(details, list) else ([details] if isinstance(details, dict) else [])
    for item in items:
        if not isinstance(item, dict):
            continue
        rate = item.get("shippingRate")
        if not isinstance(rate, dict):
            continue
        rate_cur = normalize_currency(
            rate.get("currency") if isinstance(rate.get("currency"), str) else None
        )
        if rate_cur and currency and rate_cur != currency:
            continue
        raw_val = rate.get("value") if rate.get("value") is not None else rate.get("price")
        val, _ = parse_price(raw_val, default_currency=rate_cur or currency, allow_zero=True)
        if val is not None:
            return val
    return None


def _collect_offers_from_product(
    product: dict[str, Any], id_map: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    collected: list[dict[str, Any]] = []

    def _add_offer_field(raw_offers: Any) -> None:
        items = raw_offers if isinstance(raw_offers, list) else ([raw_offers] if raw_offers else [])
        for item in items:
            resolved = _resolve_ref(item, id_map)
            if not isinstance(resolved, dict):
                continue
            collected.append(resolved)
            # AggregateOffer can contain nested offers as well.
            nested = resolved.get("offers")
            if nested:
                nested_items = nested if isinstance(nested, list) else [nested]
                for ni in nested_items:
                    n_res = _resolve_ref(ni, id_map)
                    if isinstance(n_res, dict):
                        collected.append(n_res)

    _add_offer_field(product.get("offers"))

    # ProductGroup -> hasVariant
    variants = product.get("hasVariant")
    v_items = variants if isinstance(variants, list) else ([variants] if variants else [])
    for v in v_items:
        v_res = _resolve_ref(v, id_map)
        if isinstance(v_res, dict):
            _add_offer_field(v_res.get("offers"))

    return collected


def _extract_jsonld(
    soup: BeautifulSoup, page_url: str
) -> tuple[
    str | None,
    float | None,
    str | None,
    FieldEvidence,
    Availability,
    FieldEvidence,
    float | None,
]:
    title: str | None = None
    price: float | None = None
    currency: str | None = None
    price_ev = FieldEvidence()
    availability: Availability = "unknown"
    stock_ev = FieldEvidence()
    shipping: float | None = None

    nodes: list[dict[str, Any]] = []
    scripts = soup.find_all("script", attrs={"type": re.compile(r"application/ld\+json", re.I)})
    for script in scripts:
        raw = script.string or script.get_text()
        if not raw or not raw.strip():
            continue
        try:
            parsed = json.loads(raw)
        except Exception:
            continue
        _flatten_jsonld(parsed, nodes)

    if not nodes:
        return (title, price, currency, price_ev, availability, stock_ev, shipping)

    id_map: dict[str, dict[str, Any]] = {}
    for n in nodes:
        nid = n.get("@id")
        if isinstance(nid, str) and nid:
            id_map[nid] = n

    products = [
        n for n in nodes if any(t in ("product", "productgroup") for t in _node_types(n))
    ]

    for prod in products:
        if title is None:
            title = _clean_text(prod.get("name"))

        offers = _collect_offers_from_product(prod, id_map)
        if not offers:
            continue

        # Prefer offer whose URL matches page_url (highest score) and has a valid price.
        url_priced: list[tuple[int, dict[str, Any], float, str | None, str]] = []
        any_priced: list[tuple[dict[str, Any], float, str | None, str]] = []
        url_matched: list[tuple[int, dict[str, Any]]] = []

        for offer in offers:
            offer_url = _abs_http_url(
                offer.get("url") if isinstance(offer.get("url"), str) else None, page_url
            )
            match_score = _url_match_score(offer_url, page_url)
            if match_score > 0:
                url_matched.append((match_score, offer))
            p_val, p_cur, p_raw = _extract_offer_price(offer)
            if p_val is not None and p_raw is not None:
                entry = (offer, p_val, p_cur, p_raw)
                any_priced.append(entry)
                if match_score > 0:
                    url_priced.append((match_score, offer, p_val, p_cur, p_raw))

        url_matched.sort(key=lambda x: x[0], reverse=True)
        url_matched_offers = [o for _, o in url_matched]

        chosen_offer: dict[str, Any] | None = None
        if price is None and (url_priced or any_priced):
            if url_priced:
                url_priced.sort(key=lambda x: x[0], reverse=True)
                _, chosen_offer, p_val, p_cur, p_raw = url_priced[0]
            else:
                chosen_offer, p_val, p_cur, p_raw = any_priced[0]
            price = p_val
            currency = p_cur
            price_ev = FieldEvidence(source="json_ld", confidence="high", raw_value=p_raw)
        elif url_matched_offers:
            chosen_offer = url_matched_offers[0]
        else:
            chosen_offer = offers[0]

        if shipping is None and chosen_offer is not None:
            shipping = _extract_shipping(chosen_offer, currency)

        if availability == "unknown":
            # Check chosen_offer first, then fall back to offers matching URL or first with availability.
            avail_candidates = [chosen_offer] if chosen_offer is not None else []
            for o in url_matched_offers + offers:
                if o not in avail_candidates:
                    avail_candidates.append(o)
            for o in avail_candidates:
                raw_avail = o.get("availability")
                if raw_avail is None:
                    continue
                norm_avail, _ = normalize_availability(raw_avail)
                if norm_avail != "unknown":
                    availability = norm_avail
                    stock_ev = FieldEvidence(
                        source="json_ld", confidence="high", raw_value=str(raw_avail)
                    )
                    break

        if price is not None and availability != "unknown":
            break

    return (title, price, currency, price_ev, availability, stock_ev, shipping)


def _collect_meta_map(soup: BeautifulSoup) -> dict[str, str]:
    meta_map: dict[str, str] = {}
    for tag in soup.find_all("meta"):
        content = tag.get("content")
        if not isinstance(content, str) or not content.strip():
            continue
        for attr in ("property", "name"):
            key = tag.get(attr)
            if isinstance(key, str) and key.strip():
                k = key.strip().lower()
                if k not in meta_map:
                    meta_map[k] = content.strip()
    return meta_map


def _itemprop_value(tag: Tag) -> str | None:
    for attr in ("content", "href", "datetime", "value"):
        val = tag.get(attr)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return _clean_text(tag.get_text(" ", strip=True))


def _extract_microdata_scope(
    root: Tag | BeautifulSoup,
) -> tuple[str | None, str | None, str | None]:
    raw_price: str | None = None
    raw_currency: str | None = None
    raw_avail: str | None = None

    for tag in root.find_all(attrs={"itemprop": True}):
        prop = tag.get("itemprop")
        props = prop if isinstance(prop, list) else [prop]
        prop_names = {p.strip().lower() for p in props if isinstance(p, str)}

        if raw_price is None and ("price" in prop_names or "lowprice" in prop_names):
            val = _itemprop_value(tag)
            if val:
                raw_price = val
        if raw_currency is None and "pricecurrency" in prop_names:
            val = _itemprop_value(tag)
            if val:
                raw_currency = val
        if raw_avail is None and "availability" in prop_names:
            val = _itemprop_value(tag)
            if val:
                raw_avail = val

    return (raw_price, raw_currency, raw_avail)


def _extract_microdata(
    soup: BeautifulSoup,
) -> tuple[
    float | None,
    str | None,
    FieldEvidence,
    Availability,
    FieldEvidence,
]:
    scopes = soup.find_all(
        attrs={"itemtype": re.compile(r"(?:Product|Offer)", re.IGNORECASE)}
    )

    raw_price: str | None = None
    raw_currency: str | None = None
    raw_avail: str | None = None

    for scope in scopes:
        p, c, a = _extract_microdata_scope(scope)
        if raw_price is None and p is not None:
            raw_price = p
        if raw_currency is None and c is not None:
            raw_currency = c
        if raw_avail is None and a is not None:
            raw_avail = a
        if raw_price is not None and raw_avail is not None:
            break

    # Fallback to unscoped [itemprop] tags (e.g. konzolstudio.hu fixture).
    if raw_price is None or raw_currency is None or raw_avail is None:
        p, c, a = _extract_microdata_scope(soup)
        if raw_price is None:
            raw_price = p
        if raw_currency is None:
            raw_currency = c
        if raw_avail is None:
            raw_avail = a

    price: float | None = None
    currency: str | None = None
    price_ev = FieldEvidence()
    if raw_price is not None:
        val, cur = parse_price(raw_price, default_currency=raw_currency)
        if val is not None:
            price = val
            currency = cur or normalize_currency(raw_currency)
            price_ev = FieldEvidence(
                source="microdata", confidence="high", raw_value=raw_price
            )

    availability: Availability = "unknown"
    stock_ev = FieldEvidence()
    if raw_avail is not None:
        norm_avail, _ = normalize_availability(raw_avail)
        if norm_avail != "unknown":
            availability = norm_avail
            stock_ev = FieldEvidence(
                source="microdata", confidence="high", raw_value=raw_avail
            )

    return (price, currency, price_ev, availability, stock_ev)


def _extract_balanced_json(text: str, start_brace: int) -> Any | None:
    if start_brace < 0 or start_brace >= len(text) or text[start_brace] != "{":
        return None
    depth = 0
    in_str = False
    escape = False
    for idx in range(start_brace, min(len(text), start_brace + 500_000)):
        ch = text[idx]
        if in_str:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(text[start_brace : idx + 1])
                except Exception:
                    return None
    return None


def _search_next_data(
    obj: Any,
) -> tuple[float | None, str | None, str | None, Availability, str | None]:
    """Walk __NEXT_DATA__ conservatively for product price/availability."""
    price: float | None = None
    currency: str | None = None
    raw_price: str | None = None
    availability: Availability = "unknown"
    raw_avail: str | None = None

    queue: list[tuple[Any, str | None]] = [(obj, None)]
    visited = 0
    max_nodes = 4000

    while queue and visited < max_nodes:
        node, inherited_cur = queue.pop(0)
        visited += 1
        if isinstance(node, dict):
            node_cur = normalize_currency(
                node.get("currency")
                or node.get("priceCurrency")
                or node.get("currencyCode")
                or inherited_cur
            )
            has_product_shape = any(
                k in node
                for k in (
                    "title",
                    "name",
                    "sku",
                    "productId",
                    "id",
                    "availability",
                    "inStock",
                    "isAvailable",
                    "offers",
                )
            )
            if price is None and (node_cur or has_product_shape):
                for pkey in ("salePrice", "currentPrice", "price", "finalPrice"):
                    if pkey in node and node[pkey] is not None:
                        cand = node[pkey]
                        if isinstance(cand, (int, float, str)):
                            val, cur = parse_price(cand, default_currency=node_cur)
                            if val is not None and (cur is not None or node_cur is not None):
                                price = val
                                currency = cur or node_cur
                                raw_price = str(cand)
                                break

            if availability == "unknown":
                for akey in ("availability", "stockStatus"):
                    if akey in node and node[akey] is not None:
                        avail, _ = normalize_availability(node[akey])
                        if avail != "unknown":
                            availability = avail
                            raw_avail = str(node[akey])
                            break
                if availability == "unknown" and isinstance(node.get("inStock"), bool):
                    availability = "in_stock" if node["inStock"] else "out_of_stock"
                    raw_avail = str(node["inStock"])
                elif availability == "unknown" and isinstance(node.get("isAvailable"), bool):
                    availability = "in_stock" if node["isAvailable"] else "out_of_stock"
                    raw_avail = str(node["isAvailable"])

            if price is not None and availability != "unknown":
                break

            for v in node.values():
                if isinstance(v, (dict, list)):
                    queue.append((v, node_cur))
        elif isinstance(node, list):
            for item in node:
                if isinstance(item, (dict, list)):
                    queue.append((item, inherited_cur))

    return (price, currency, raw_price, availability, raw_avail)


def _extract_embedded_state(
    soup: BeautifulSoup,
) -> tuple[
    float | None,
    str | None,
    FieldEvidence,
    Availability,
    FieldEvidence,
]:
    price: float | None = None
    currency: str | None = None
    price_ev = FieldEvidence()
    availability: Availability = "unknown"
    stock_ev = FieldEvidence()

    try:
        # 1. __NEXT_DATA__
        next_tag = soup.find("script", id="__NEXT_DATA__")
        if next_tag and (next_tag.string or next_tag.get_text()):
            try:
                nd = json.loads(next_tag.string or next_tag.get_text())
                p, c, rp, a, ra = _search_next_data(nd)
                if p is not None and rp is not None:
                    price, currency = p, c
                    price_ev = FieldEvidence(
                        source="embedded_state", confidence="medium", raw_value=rp
                    )
                if a != "unknown" and ra is not None:
                    availability = a
                    stock_ev = FieldEvidence(
                        source="embedded_state", confidence="medium", raw_value=ra
                    )
            except Exception:
                pass

        if price is not None and availability != "unknown":
            return (price, currency, price_ev, availability, stock_ev)

        # 2. Shopify var meta / ShopifyAnalytics & GTM dataLayer
        for script in soup.find_all("script"):
            if script.get("type") and "json" in str(script.get("type")).lower():
                continue
            text = script.string or script.get_text()
            if not text:
                continue

            # Shopify
            if price is None and ("ShopifyAnalytics" in text or "var meta" in text):
                for m in re.finditer(
                    r"(?:ShopifyAnalytics\.meta|var\s+meta)\s*=\s*\{", text
                ):
                    obj = _extract_balanced_json(text, m.end() - 1)
                    if not isinstance(obj, dict):
                        continue
                    prod = obj.get("product")
                    if not isinstance(prod, dict):
                        continue
                    variants = prod.get("variants")
                    if not isinstance(variants, list) or not variants:
                        continue
                    v0 = variants[0]
                    if not isinstance(v0, dict):
                        continue
                    cur = normalize_currency(
                        obj.get("currency")
                        if isinstance(obj.get("currency"), str)
                        else None
                    )
                    raw_p = v0.get("price")
                    val, parsed_cur = parse_price(raw_p, default_currency=cur)
                    if val is not None:
                        price = val
                        currency = parsed_cur or cur
                        price_ev = FieldEvidence(
                            source="embedded_state",
                            confidence="medium",
                            raw_value=str(raw_p),
                        )
                    if availability == "unknown" and isinstance(v0.get("available"), bool):
                        availability = "in_stock" if v0["available"] else "out_of_stock"
                        stock_ev = FieldEvidence(
                            source="embedded_state",
                            confidence="medium",
                            raw_value=str(v0["available"]),
                        )
                    break

            # GTM dataLayer
            if price is None and "dataLayer" in text:
                for m in re.finditer(r"dataLayer\.push\s*\(\s*\{", text):
                    obj = _extract_balanced_json(text, m.end() - 1)
                    if not isinstance(obj, dict):
                        continue
                    ecom = obj.get("ecommerce")
                    if not isinstance(ecom, dict):
                        continue
                    event = obj.get("event")
                    if event != "view_item" and "detail" not in ecom:
                        continue

                    cur = normalize_currency(
                        ecom.get("currency") or ecom.get("currencyCode")
                    )
                    raw_p: Any = None
                    items = ecom.get("items")
                    if isinstance(items, list) and items and isinstance(items[0], dict):
                        raw_p = items[0].get("price")
                    if raw_p is None:
                        detail = ecom.get("detail")
                        if isinstance(detail, dict):
                            prods = detail.get("products")
                            if isinstance(prods, list) and prods and isinstance(prods[0], dict):
                                raw_p = prods[0].get("price")
                    if raw_p is None:
                        raw_p = ecom.get("value")

                    val, parsed_cur = parse_price(raw_p, default_currency=cur)
                    if val is not None:
                        price = val
                        currency = parsed_cur or cur
                        price_ev = FieldEvidence(
                            source="embedded_state",
                            confidence="medium",
                            raw_value=str(raw_p),
                        )
                        break

    except Exception:
        pass

    return (price, currency, price_ev, availability, stock_ev)


def _attr_text(tag: Tag) -> str:
    parts: list[str] = []
    cls = tag.get("class")
    if isinstance(cls, list):
        parts.extend(str(c) for c in cls)
    elif isinstance(cls, str):
        parts.append(cls)
    tid = tag.get("id")
    if isinstance(tid, str):
        parts.append(tid)
    return " ".join(parts)


def _strip_dom_noise(soup: BeautifulSoup) -> None:
    for tag_name in (
        "header",
        "footer",
        "nav",
        "aside",
        "script",
        "style",
        "noscript",
        "template",
        "del",
        "s",
    ):
        for el in soup.find_all(tag_name):
            el.decompose()

    for el in list(soup.find_all(True)):
        if el.parent is None or el.name in ("html", "body"):
            continue
        if _STRIP_CLASS_ID_RE.search(_attr_text(el)):
            el.decompose()


def _filter_leaf_candidates(candidates: list[tuple[Tag, Any]]) -> list[tuple[Tag, Any]]:
    """Keep elements that are not ancestors of another candidate element."""
    candidate_ids = {id(el) for el, _ in candidates}
    kept: list[tuple[Tag, Any]] = []
    for el, payload in candidates:
        has_candidate_descendant = any(
            id(desc) in candidate_ids
            for desc in el.descendants
            if isinstance(desc, Tag)
        )
        if not has_candidate_descendant:
            kept.append((el, payload))
    return kept


def _extract_dom(
    soup: BeautifulSoup,
    need_price: bool,
    need_stock: bool,
    warnings: list[str],
) -> tuple[
    float | None,
    str | None,
    FieldEvidence,
    Availability,
    FieldEvidence,
]:
    _strip_dom_noise(soup)

    price: float | None = None
    currency: str | None = None
    price_ev = FieldEvidence()
    availability: Availability = "unknown"
    stock_ev = FieldEvidence()

    if need_price:
        raw_candidates: list[tuple[Tag, tuple[float, str, str]]] = []
        for el in soup.find_all(True):
            if not _DOM_PRICE_ATTR_RE.search(_attr_text(el)):
                continue
            text = _clean_text(el.get_text(" ", strip=True))
            if not text or len(text) > 120:
                continue
            val, cur = parse_price(text, default_currency=None)
            # Require explicit currency marker in DOM fallback.
            if val is not None and cur is not None:
                raw_candidates.append((el, (val, cur, text)))

        leaf_candidates = _filter_leaf_candidates(raw_candidates)
        if leaf_candidates:
            distinct = {(round(p[0], 2), p[1]) for _, p in leaf_candidates}
            if len(distinct) == 1:
                val, cur, text = leaf_candidates[0][1]
                price = val
                currency = cur
                price_ev = FieldEvidence(
                    source="dom", confidence="low", raw_value=text
                )
            else:
                warnings.append("ambiguous_dom_prices")

    if need_stock:
        stock_candidates: list[tuple[Tag, tuple[Availability, str]]] = []
        for el in soup.find_all(True):
            if not _DOM_STOCK_ATTR_RE.search(_attr_text(el)):
                continue
            text = _clean_text(el.get_text(" ", strip=True))
            if not text or len(text) > 200:
                continue
            avail, _ = normalize_availability(text)
            if avail != "unknown":
                stock_candidates.append((el, (avail, text)))

        leaf_stock = _filter_leaf_candidates(stock_candidates)
        if leaf_stock:
            distinct_avail = {s[0] for _, s in leaf_stock}
            if len(distinct_avail) == 1:
                avail, text = leaf_stock[0][1]
                availability = avail
                stock_ev = FieldEvidence(
                    source="dom", confidence="low", raw_value=text
                )
            else:
                warnings.append("ambiguous_dom_availability")

    return (price, currency, price_ev, availability, stock_ev)


def extract(html: str, url: str) -> ExtractionResult:
    """Extract product price, currency, availability, and metadata from raw HTML."""
    result = ExtractionResult()
    if not html or not html.strip():
        return result

    soup = BeautifulSoup(html, "lxml")

    # Canonical URL
    canon_tag = soup.find("link", attrs={"rel": re.compile(r"\bcanonical\b", re.I)})
    if canon_tag and isinstance(canon_tag.get("href"), str):
        result.canonical_url = _abs_http_url(canon_tag["href"], url)

    # Meta tags map (needed for og:title and Layer 2)
    meta_map = _collect_meta_map(soup)
    doc_title = _clean_text(soup.title.get_text(" ", strip=True)) if soup.title else None
    h1_tag = soup.find("h1")
    h1_title = _clean_text(h1_tag.get_text(" ", strip=True)) if h1_tag else None
    og_title = _clean_text(meta_map.get("og:title"))

    # Fast-path challenge title check BEFORE extracting fields
    if (doc_title and _CHALLENGE_TITLE_RE.search(doc_title)) or (
        h1_title and _CHALLENGE_TITLE_RE.search(h1_title)
    ):
        result.title = og_title or h1_title or doc_title
        result.is_challenge = True
        return result

    # Layer 1: JSON-LD
    ld_title, ld_price, ld_cur, ld_pev, ld_avail, ld_sev, ld_ship = _extract_jsonld(
        soup, url
    )
    if ld_price is not None:
        result.price = ld_price
        result.currency = ld_cur
        result.price_evidence = ld_pev
    if ld_avail != "unknown":
        result.availability = ld_avail
        result.stock_evidence = ld_sev
    if ld_ship is not None:
        result.shipping = ld_ship

    # Title resolution: JSON-LD name -> og:title -> <h1> -> <title>
    result.title = ld_title or og_title or h1_title or doc_title

    # Layer 2a: OpenGraph / product meta tags
    if result.price is None:
        raw_og_price = meta_map.get("product:price:amount") or meta_map.get("og:price:amount")
        raw_og_cur = meta_map.get("product:price:currency") or meta_map.get("og:price:currency")
        if raw_og_price:
            val, cur = parse_price(raw_og_price, default_currency=raw_og_cur)
            if val is not None:
                result.price = val
                result.currency = cur or normalize_currency(raw_og_cur)
                result.price_evidence = FieldEvidence(
                    source="og", confidence="high", raw_value=raw_og_price
                )

    if result.availability == "unknown":
        raw_og_avail = meta_map.get("product:availability") or meta_map.get("og:availability")
        if raw_og_avail:
            avail, _ = normalize_availability(raw_og_avail)
            if avail != "unknown":
                result.availability = avail
                result.stock_evidence = FieldEvidence(
                    source="og", confidence="high", raw_value=raw_og_avail
                )

    # Layer 2b: Microdata
    if result.price is None or result.availability == "unknown":
        md_price, md_cur, md_pev, md_avail, md_sev = _extract_microdata(soup)
        if result.price is None and md_price is not None:
            result.price = md_price
            result.currency = md_cur
            result.price_evidence = md_pev
        if result.availability == "unknown" and md_avail != "unknown":
            result.availability = md_avail
            result.stock_evidence = md_sev

    # Layer 3: Embedded state
    if result.price is None or result.availability == "unknown":
        es_price, es_cur, es_pev, es_avail, es_sev = _extract_embedded_state(soup)
        if result.price is None and es_price is not None:
            result.price = es_price
            result.currency = es_cur
            result.price_evidence = es_pev
        if result.availability == "unknown" and es_avail != "unknown":
            result.availability = es_avail
            result.stock_evidence = es_sev

    # Check for interstitial challenge markers only if structured layers found
    # neither price nor availability (avoids false positives on product pages
    # that embed passive bot-detection or form captchas).
    if (
        result.price is None
        and result.availability == "unknown"
        and is_challenge_html(html, doc_title)
    ):
        result.title = og_title or h1_title or doc_title
        result.is_challenge = True
        return result

    # Layer 4: Conservative DOM (mutates soup in place; must run last)
    if result.price is None or result.availability == "unknown":
        dom_price, dom_cur, dom_pev, dom_avail, dom_sev = _extract_dom(
            soup,
            need_price=result.price is None,
            need_stock=result.availability == "unknown",
            warnings=result.warnings,
        )
        if result.price is None and dom_price is not None:
            result.price = dom_price
            result.currency = dom_cur
            result.price_evidence = dom_pev
        if result.availability == "unknown" and dom_avail != "unknown":
            result.availability = dom_avail
            result.stock_evidence = dom_sev

    return result
