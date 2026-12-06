from __future__ import annotations

import asyncio
import ipaddress
import socket
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser
from weakref import WeakKeyDictionary

import httpx

from .extractors import ExtractionResult, extract, is_challenge_html
from .models import FetchStatus

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)
ACCEPT_LANGUAGE = "hu-HU,hu;q=0.9,en;q=0.8"

HTTP_TIMEOUT_S = 12.0
PLAYWRIGHT_TIMEOUT_MS = 15000
PLAYWRIGHT_SETTLE_MS = 2000
MAX_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_REDIRECTS = 5
ROBOTS_TTL_S = 6 * 3600  # 6 hours
HOST_GAP_S = 1.5

NEVER_FETCH_DOMAINS = (
    "arukereso.hu",
    "argep.hu",
    "themacindex.com",
)


@dataclass
class FetchOutcome:
    url: str
    final_url: str
    status: FetchStatus
    http_status: int | None = None
    fetch_method: str = "none"  # "http" | "playwright" | "none"
    extraction: ExtractionResult | None = None
    warnings: list[str] = field(default_factory=list)
    error_detail: str | None = None
    etag: str | None = None
    last_modified: str | None = None
    raw_html: str | None = None


# Per-event-loop rate-limiting and Playwright state
_loop_host_locks: WeakKeyDictionary[asyncio.AbstractEventLoop, dict[str, asyncio.Lock]] = (
    WeakKeyDictionary()
)
_loop_host_last_ts: WeakKeyDictionary[asyncio.AbstractEventLoop, dict[str, float]] = (
    WeakKeyDictionary()
)
_robots_cache: dict[str, tuple[float, RobotFileParser | None]] = {}

_pw_lock: asyncio.Lock | None = None
_pw_lock_loop: asyncio.AbstractEventLoop | None = None
_playwright_runtime: Any = None
_playwright_browser: Any = None
_playwright_loop: asyncio.AbstractEventLoop | None = None


def _get_pw_lock() -> asyncio.Lock:
    global _pw_lock, _pw_lock_loop
    loop = asyncio.get_running_loop()
    if _pw_lock is None or _pw_lock_loop is not loop:
        _pw_lock = asyncio.Lock()
        _pw_lock_loop = loop
    return _pw_lock


def is_never_fetch_host(hostname: str) -> bool:
    host = hostname.lower().rstrip(".")
    return any(host == d or host.endswith("." + d) for d in NEVER_FETCH_DOMAINS)


def _is_disallowed_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        if _is_disallowed_ip(ip_obj.ipv4_mapped):
            return True
    return bool(
        ip_obj.is_loopback
        or ip_obj.is_private
        or ip_obj.is_link_local
        or ip_obj.is_unspecified
        or ip_obj.is_reserved
        or ip_obj.is_multicast
    )


async def validate_url_ssrf(url: str) -> tuple[bool, str | None, FetchStatus | None]:
    """
    Validate URL scheme, blocked price-comparison domains, and SSRF safety.
    Returns (ok, error_detail, failure_status).
    """
    try:
        parsed = urlparse(url)
        _ = parsed.port  # validates port range/syntax
    except Exception as exc:
        return (False, f"Invalid URL: {exc}", "error")

    if parsed.scheme.lower() not in ("http", "https"):
        return (False, f"Unsupported URL scheme: {parsed.scheme!r}", "error")

    host = parsed.hostname
    if not host:
        return (False, "URL missing hostname", "error")

    host_lower = host.lower().rstrip(".")

    if is_never_fetch_host(host_lower):
        return (False, "price-comparison site", "blocked_robots")

    if host_lower == "localhost" or host_lower.endswith(".localhost"):
        return (False, f"SSRF blocked host: {host_lower}", "error")

    # Check raw IP literals without touching DNS or network.
    try:
        ip_literal = ipaddress.ip_address(host_lower)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        if _is_disallowed_ip(ip_literal):
            return (False, f"SSRF blocked IP address: {ip_literal}", "error")
        return (True, None, None)

    # Resolve hostname via socket.getaddrinfo and verify all resolved IPs.
    try:
        infos = await asyncio.to_thread(
            socket.getaddrinfo, host_lower, None, type=socket.SOCK_STREAM
        )
    except socket.gaierror as exc:
        return (False, f"DNS resolution failed for {host_lower}: {exc}", "error")
    except Exception as exc:
        return (False, f"Host resolution error for {host_lower}: {exc}", "error")

    if not infos:
        return (False, f"No DNS records for {host_lower}", "error")

    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        raw_ip = sockaddr[0].split("%")[0]  # strip IPv6 zone ID if present
        try:
            resolved_ip = ipaddress.ip_address(raw_ip)
        except ValueError:
            return (False, f"Invalid resolved IP {raw_ip!r}", "error")
        if _is_disallowed_ip(resolved_ip):
            return (
                False,
                f"SSRF blocked resolved IP {resolved_ip} for {host_lower}",
                "error",
            )

    return (True, None, None)


async def _acquire_host_slot(host: str) -> None:
    loop = asyncio.get_running_loop()
    locks = _loop_host_locks.setdefault(loop, {})
    last_ts = _loop_host_last_ts.setdefault(loop, {})
    lock = locks.setdefault(host, asyncio.Lock())

    async with lock:
        now = time.monotonic()
        prev = last_ts.get(host)
        if prev is not None:
            wait = HOST_GAP_S - (now - prev)
            if wait > 0:
                await asyncio.sleep(wait)
        last_ts[host] = time.monotonic()


def _base_headers() -> dict[str, str]:
    return {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": ACCEPT_LANGUAGE,
    }


async def _is_allowed_by_robots(url: str, client: httpx.AsyncClient) -> bool:
    parsed = urlparse(url)
    origin = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
    host = (parsed.hostname or "").lower()
    now = time.monotonic()

    cached = _robots_cache.get(origin)
    if cached is not None and cached[0] > now:
        rp = cached[1]
        return True if rp is None else rp.can_fetch(USER_AGENT, url)

    robots_url = f"{origin}/robots.txt"
    rp: RobotFileParser | None = None
    try:
        await _acquire_host_slot(host)
        resp = await client.get(
            robots_url,
            headers=_base_headers(),
            timeout=5.0,
            follow_redirects=False,
        )
        if resp.status_code == 200:
            parser = RobotFileParser()
            parser.set_url(robots_url)
            parser.parse(resp.text.splitlines())
            rp = parser
        elif resp.status_code in (401, 403):
            parser = RobotFileParser()
            parser.disallow_all = True
            rp = parser
        else:
            rp = None
    except Exception:
        rp = None

    _robots_cache[origin] = (now + ROBOTS_TTL_S, rp)
    return True if rp is None else rp.can_fetch(USER_AGENT, url)


async def _read_limited_text(resp: httpx.Response) -> tuple[str, bool]:
    chunks: list[bytes] = []
    total = 0
    truncated = False
    async for chunk in resp.aiter_bytes():
        remaining = MAX_BYTES - total
        if remaining <= 0:
            truncated = True
            break
        if len(chunk) > remaining:
            chunks.append(chunk[:remaining])
            total += remaining
            truncated = True
            break
        chunks.append(chunk)
        total += len(chunk)

    raw = b"".join(chunks)
    encoding = resp.encoding or "utf-8"
    try:
        text = raw.decode(encoding, errors="replace")
    except LookupError:
        text = raw.decode("utf-8", errors="replace")
    return (text, truncated)


async def _get_playwright_browser() -> Any:
    global _playwright_runtime, _playwright_browser, _playwright_loop

    loop = asyncio.get_running_loop()
    async with _get_pw_lock():
        if (
            _playwright_browser is not None
            and _playwright_loop is loop
            and _playwright_browser.is_connected()
        ):
            return _playwright_browser

        # Clean up any stale runtime from a previous loop if still open
        if _playwright_browser is not None or _playwright_runtime is not None:
            await _close_playwright_unlocked()

        from playwright.async_api import async_playwright

        pw = await async_playwright().start()
        browser = await pw.chromium.launch(headless=True)
        _playwright_runtime = pw
        _playwright_browser = browser
        _playwright_loop = loop
        return _playwright_browser


async def _close_playwright_unlocked() -> None:
    global _playwright_runtime, _playwright_browser, _playwright_loop
    browser = _playwright_browser
    pw = _playwright_runtime
    _playwright_browser = None
    _playwright_runtime = None
    _playwright_loop = None

    if browser is not None:
        try:
            await browser.close()
        except Exception:
            pass
    if pw is not None:
        try:
            await pw.stop()
        except Exception:
            pass


async def shutdown() -> None:
    """Cleanly close the shared Playwright browser and runtime."""
    async with _get_pw_lock():
        await _close_playwright_unlocked()


async def _fetch_playwright(url: str) -> tuple[str, str | None, str]:
    browser = await _get_playwright_browser()
    context = await browser.new_context(
        user_agent=USER_AGENT,
        locale="hu-HU",
        extra_http_headers={"Accept-Language": ACCEPT_LANGUAGE},
    )
    try:
        page = await context.new_page()

        async def _route_handler(route: Any) -> None:
            if route.request.resource_type in ("image", "media", "font"):
                await route.abort()
                return
            await route.continue_()

        await page.route("**/*", _route_handler)
        await page.goto(
            url, wait_until="domcontentloaded", timeout=PLAYWRIGHT_TIMEOUT_MS
        )
        await page.wait_for_timeout(PLAYWRIGHT_SETTLE_MS)
        html = await page.content()
        title = await page.title()
        final_url = page.url or url
        return (html, title or None, final_url)
    finally:
        try:
            await context.close()
        except Exception:
            pass


def _merge_extractions(
    tier1: ExtractionResult, tier2: ExtractionResult
) -> tuple[ExtractionResult, bool]:
    """Merge Tier 2 fields only where Tier 1 missed them. Returns (merged, used_t2)."""
    merged = ExtractionResult(
        title=tier1.title,
        canonical_url=tier1.canonical_url,
        price=tier1.price,
        currency=tier1.currency,
        availability=tier1.availability,
        shipping=tier1.shipping,
        price_evidence=tier1.price_evidence,
        stock_evidence=tier1.stock_evidence,
        warnings=list(tier1.warnings),
        is_challenge=tier1.is_challenge,
    )
    used_t2 = False

    if merged.title is None and tier2.title is not None:
        merged.title = tier2.title
    if merged.canonical_url is None and tier2.canonical_url is not None:
        merged.canonical_url = tier2.canonical_url
    if merged.price is None and tier2.price is not None:
        merged.price = tier2.price
        merged.currency = tier2.currency
        merged.price_evidence = tier2.price_evidence
        used_t2 = True
    if merged.availability == "unknown" and tier2.availability != "unknown":
        merged.availability = tier2.availability
        merged.stock_evidence = tier2.stock_evidence
        used_t2 = True
    if merged.shipping is None and tier2.shipping is not None:
        merged.shipping = tier2.shipping
        used_t2 = True
    for w in tier2.warnings:
        if w not in merged.warnings:
            merged.warnings.append(w)

    return (merged, used_t2)


async def fetch_and_extract(
    url: str,
    *,
    use_browser: bool = True,
    respect_robots: bool = True,
) -> FetchOutcome:
    """Validate URL, respect robots/rate-limit, fetch via Tier 1 HTTP and optional Tier 2 Playwright."""
    ok, err_detail, fail_status = await validate_url_ssrf(url)
    if not ok:
        return FetchOutcome(
            url=url,
            final_url=url,
            status=fail_status or "error",
            fetch_method="none",
            error_detail=err_detail,
        )

    warnings: list[str] = []
    current_url = url
    html = ""
    http_status: int | None = None
    etag: str | None = None
    last_modified: str | None = None

    try:
        async with httpx.AsyncClient(
            timeout=HTTP_TIMEOUT_S,
            follow_redirects=False,
        ) as client:
            for hop in range(MAX_REDIRECTS + 1):
                if respect_robots:
                    allowed = await _is_allowed_by_robots(current_url, client)
                    if not allowed:
                        return FetchOutcome(
                            url=url,
                            final_url=current_url,
                            status="blocked_robots",
                            fetch_method="none",
                            error_detail="disallowed by robots.txt",
                        )

                host = (urlparse(current_url).hostname or "").lower()
                await _acquire_host_slot(host)

                async with client.stream(
                    "GET", current_url, headers=_base_headers()
                ) as resp:
                    http_status = resp.status_code

                    if http_status in (301, 302, 303, 307, 308):
                        location = resp.headers.get("location")
                        if not location:
                            return FetchOutcome(
                                url=url,
                                final_url=current_url,
                                status="error",
                                http_status=http_status,
                                fetch_method="http",
                                error_detail=f"Redirect {http_status} missing Location",
                            )
                        if hop >= MAX_REDIRECTS:
                            return FetchOutcome(
                                url=url,
                                final_url=current_url,
                                status="error",
                                http_status=http_status,
                                fetch_method="http",
                                error_detail="Too many redirects",
                            )
                        next_url = urljoin(current_url, location)
                        ok_next, err_next, fail_next = await validate_url_ssrf(next_url)
                        if not ok_next:
                            return FetchOutcome(
                                url=url,
                                final_url=next_url,
                                status=fail_next or "error",
                                http_status=http_status,
                                fetch_method="http",
                                error_detail=err_next,
                            )
                        current_url = next_url
                        continue

                    etag = resp.headers.get("etag")
                    last_modified = resp.headers.get("last-modified")

                    if http_status in (404, 410):
                        return FetchOutcome(
                            url=url,
                            final_url=current_url,
                            status="not_found",
                            http_status=http_status,
                            fetch_method="http",
                            error_detail=f"HTTP {http_status}",
                            etag=etag,
                            last_modified=last_modified,
                        )

                    if http_status in (401, 403, 429, 503):
                        return FetchOutcome(
                            url=url,
                            final_url=current_url,
                            status="blocked_antibot",
                            http_status=http_status,
                            fetch_method="http",
                            error_detail=f"HTTP {http_status}",
                            etag=etag,
                            last_modified=last_modified,
                        )

                    if http_status >= 400:
                        return FetchOutcome(
                            url=url,
                            final_url=current_url,
                            status="error",
                            http_status=http_status,
                            fetch_method="http",
                            error_detail=f"HTTP {http_status}",
                            etag=etag,
                            last_modified=last_modified,
                        )

                    html, truncated = await _read_limited_text(resp)
                    if truncated:
                        warnings.append("response_truncated_5mb")
                    break

    except httpx.TimeoutException as exc:
        return FetchOutcome(
            url=url,
            final_url=current_url,
            status="timeout",
            http_status=http_status,
            fetch_method="http",
            error_detail=str(exc) or "Request timed out",
        )
    except httpx.HTTPError as exc:
        return FetchOutcome(
            url=url,
            final_url=current_url,
            status="error",
            http_status=http_status,
            fetch_method="http",
            error_detail=str(exc) or type(exc).__name__,
        )

    tier1 = extract(html, current_url)
    if tier1.is_challenge:
        return FetchOutcome(
            url=url,
            final_url=current_url,
            status="blocked_antibot",
            http_status=http_status,
            fetch_method="http",
            extraction=ExtractionResult(
                title=tier1.title,
                canonical_url=tier1.canonical_url,
                is_challenge=True,
            ),
            warnings=warnings,
            error_detail="anti-bot challenge detected",
            etag=etag,
            last_modified=last_modified,
            raw_html=html,
        )

    fetch_method = "http"
    final_extraction = tier1
    final_html = html

    # Tier 2: Playwright fallback only on HTTP 200 when price or availability is missing
    if (
        use_browser
        and http_status == 200
        and (tier1.price is None or tier1.availability == "unknown")
    ):
        try:
            rendered_html, rendered_title, rendered_url = await _fetch_playwright(
                current_url
            )
            tier2 = extract(rendered_html, rendered_url)
            if (
                tier2.is_challenge
                or (rendered_title and is_challenge_html("", rendered_title))
                or (
                    tier2.price is None
                    and tier2.availability == "unknown"
                    and is_challenge_html(rendered_html, rendered_title)
                )
            ):
                return FetchOutcome(
                    url=url,
                    final_url=rendered_url,
                    status="blocked_antibot",
                    http_status=http_status,
                    fetch_method="playwright",
                    extraction=ExtractionResult(
                        title=rendered_title or tier2.title or tier1.title,
                        canonical_url=tier1.canonical_url,
                        is_challenge=True,
                    ),
                    warnings=warnings,
                    error_detail="anti-bot challenge detected in browser",
                    etag=etag,
                    last_modified=last_modified,
                    raw_html=rendered_html,
                )
            final_extraction, _ = _merge_extractions(tier1, tier2)
            current_url = rendered_url
            fetch_method = "playwright"
            final_html = rendered_html
        except Exception as exc:
            warnings.append(f"playwright_fallback_failed: {exc}")

    for w in final_extraction.warnings:
        if w not in warnings:
            warnings.append(w)

    status: FetchStatus = (
        "ok"
        if (final_extraction.price is not None or final_extraction.availability != "unknown")
        else "no_product_data"
    )

    return FetchOutcome(
        url=url,
        final_url=current_url,
        status=status,
        http_status=http_status,
        fetch_method=fetch_method,
        extraction=final_extraction,
        warnings=warnings,
        etag=etag,
        last_modified=last_modified,
        raw_html=final_html,
    )
