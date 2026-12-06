"""FastAPI server for the standalone Price & Stock Checker."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import engine
from .models import FieldEvidence, PriceCheckResult, CouponCheckSummary
from .coupons import discover_coupons_and_programs

STATIC_INDEX = Path(__file__).resolve().parent.parent / "static" / "index.html"


class CheckRequest(BaseModel):
    """Request body for checking a single product URL."""

    url: str = Field(..., min_length=1, description="HTTP/HTTPS URL to check.")
    use_browser: bool = True
    respect_robots: bool = True
    use_api_fallback: bool = True
    known_title: str | None = None
    check_coupons: bool = False
    verify_coupons_in_cart: bool = False


class BatchCheckRequest(BaseModel):
    """Request body for checking up to 20 product URLs."""

    urls: list[str] = Field(..., min_length=1, max_length=20)
    use_browser: bool = True
    respect_robots: bool = True
    use_api_fallback: bool = True
    check_coupons: bool = False
    verify_coupons_in_cart: bool = False


class CouponApiRequest(BaseModel):
    url: str = Field(..., min_length=1)
    title: str | None = None
    product_price: float | None = None
    verify_in_cart: bool = False


def _validate_http_url(raw_url: str) -> str | None:
    """Return an error reason if raw_url is not a valid http/https URL, else None."""
    trimmed = raw_url.strip()
    if not trimmed:
        return "URL must not be empty."
    parsed = urlparse(trimmed)
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        label = scheme or "(missing)"
        return f"Unsupported URL scheme '{label}'. Only http and https are allowed."
    if not parsed.netloc:
        return "URL is missing a hostname."
    return None


def _retailer_from_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    host = (parsed.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    return host or "unknown"


def _invalid_url_result(raw_url: str, reason: str) -> PriceCheckResult:
    cleaned = raw_url.strip()
    return PriceCheckResult(
        url=cleaned,
        final_url=cleaned,
        canonical_url=None,
        retailer=_retailer_from_url(cleaned),
        title=None,
        status="error",
        http_status=None,
        fetch_method="none",
        elapsed_ms=0,
        price=None,
        price_int=None,
        currency=None,
        in_stock=None,
        availability="unknown",
        shipping=None,
        price_evidence=FieldEvidence(),
        stock_evidence=FieldEvidence(),
        warnings=[],
        error_detail=reason,
        etag=None,
        last_modified=None,
        checked_at=datetime.now(timezone.utc).isoformat(),
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Cleanly shut down shared browser/HTTP resources when the server stops."""
    try:
        yield
    finally:
        shutdown_fn = getattr(engine, "shutdown", None)
        if callable(shutdown_fn):
            await shutdown_fn()


app = FastAPI(
    title="Price & Stock Checker",
    description="Standalone live price and stock extractor for Hungarian and international e-commerce pages.",
    version="0.1.0",
    lifespan=lifespan,
)


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    """Serve the standalone HTML UI."""
    return FileResponse(STATIC_INDEX, media_type="text/html; charset=utf-8")


@app.get("/api/health")
async def health() -> dict[str, bool]:
    """Liveness check endpoint."""
    return {"ok": True}


@app.post("/api/check", response_model=PriceCheckResult)
async def check_single(req: CheckRequest) -> PriceCheckResult:
    """Check price and stock for a single URL."""
    cleaned = req.url.strip()
    err = _validate_http_url(cleaned)
    if err is not None:
        return _invalid_url_result(cleaned, err)
    return await engine.check_url(
        cleaned,
        use_browser=req.use_browser,
        respect_robots=req.respect_robots,
        use_api_fallback=req.use_api_fallback,
        known_title=req.known_title,
        check_coupons=req.check_coupons,
        verify_coupons_in_cart=req.verify_coupons_in_cart,
    )


@app.post("/api/coupons", response_model=CouponCheckSummary)
async def check_coupons_endpoint(req: CouponApiRequest) -> CouponCheckSummary:
    """Discover and verify coupons and store programs for a given URL."""
    cleaned = req.url.strip()
    err = _validate_http_url(cleaned)
    if err is not None:
        return CouponCheckSummary(
            url=cleaned,
            retailer=_retailer_from_url(cleaned),
            warnings=[err],
        )
    return await discover_coupons_and_programs(
        cleaned,
        title=req.title,
        product_price=req.product_price,
        verify_in_cart=req.verify_in_cart,
    )


@app.post("/api/check-batch", response_model=list[PriceCheckResult])
async def check_batch(req: BatchCheckRequest) -> list[PriceCheckResult]:
    """Check price and stock for up to 20 URLs."""
    results: list[PriceCheckResult | None] = [None] * len(req.urls)
    valid_indices: list[int] = []
    valid_urls: list[str] = []

    for idx, raw in enumerate(req.urls):
        cleaned = raw.strip()
        err = _validate_http_url(cleaned)
        if err is not None:
            results[idx] = _invalid_url_result(cleaned, err)
        else:
            valid_indices.append(idx)
            valid_urls.append(cleaned)

    if valid_urls:
        checked = await engine.check_urls(
            valid_urls,
            use_browser=req.use_browser,
            respect_robots=req.respect_robots,
            use_api_fallback=req.use_api_fallback,
            check_coupons=req.check_coupons,
            verify_coupons_in_cart=req.verify_coupons_in_cart,
        )
        for idx, res in zip(valid_indices, checked):
            results[idx] = res

    return [r for r in results if r is not None]


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("price_tracker.server:app", host="127.0.0.1", port=8787)
