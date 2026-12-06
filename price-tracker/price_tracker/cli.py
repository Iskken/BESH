"""CLI entry point for checking product URLs from the terminal."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import Sequence

from . import engine
from .models import FieldEvidence, PriceCheckResult
from .db_adapter import LurkPostgresAdapter


def _format_price(res: PriceCheckResult) -> str:
    if res.price is None:
        return "Price not found"
    currency = res.currency or ""
    if res.price_int is not None and res.price == float(res.price_int):
        amount = f"{res.price_int:,}".replace(",", " ")
    else:
        amount = f"{res.price:,.2f}".replace(",", " ")
    base = f"{amount} {currency}".strip()
    if res.shipping is not None:
        ship_str = f"{int(res.shipping):,}".replace(",", " ") if res.shipping.is_integer() else f"{res.shipping:.2f}"
        return f"{base} (shipping: {ship_str} {currency})".strip()
    return base


def _format_stock(res: PriceCheckResult) -> str:
    labels = {
        "in_stock": "In Stock",
        "out_of_stock": "Out of Stock",
        "limited": "Limited",
        "preorder": "Preorder",
        "unknown": "No stock info",
    }
    label = labels.get(res.availability, "No stock info")
    if res.in_stock is True and res.availability == "unknown":
        label = "In Stock"
    elif res.in_stock is False and res.availability == "unknown":
        label = "Out of Stock"
    return f"{label} (availability={res.availability}, in_stock={res.in_stock})"


def _format_evidence(name: str, ev: FieldEvidence) -> str:
    if not ev.source and ev.confidence == "none" and ev.raw_value is None:
        return f"{name}: none"
    parts = [f"source={ev.source or 'none'}", f"confidence={ev.confidence}"]
    if ev.raw_value is not None:
        parts.append(f"raw={ev.raw_value!r}")
    return f"{name}: {', '.join(parts)}"


def format_result_human(res: PriceCheckResult) -> str:
    """Format a single PriceCheckResult for terminal display."""
    lines = [
        f"URL:          {res.url}",
    ]
    if res.final_url and res.final_url != res.url:
        lines.append(f"Final URL:    {res.final_url}")
    lines.extend(
        [
            f"Retailer:     {res.retailer}",
            f"Status:       {res.status} (http={res.http_status}, method={res.fetch_method}, {res.elapsed_ms} ms)",
            f"Title:        {res.title or '(none)'}",
            f"Price:        {_format_price(res)}",
            f"Stock:        {_format_stock(res)}",
            f"Evidence:     {_format_evidence('price', res.price_evidence)}",
            f"              {_format_evidence('stock', res.stock_evidence)}",
        ]
    )
    if res.coupons:
        active_coupons = [c for c in res.coupons if c.active]
        inactive_coupons = [c for c in res.coupons if not c.active]
        lines.append(f"Coupons:      {len(active_coupons)} active, {len(inactive_coupons)} disabled")
        for c in active_coupons:
            disc = f" ({c.discount_text})" if c.discount_text else ""
            lines.append(f"  - [{c.code}]{disc} status={c.status}")
    if res.programs:
        active_progs = [p for p in res.programs if p.active]
        lines.append(f"Store Programs: {len(active_progs)} active")
        for p in active_progs:
            lines.append(f"  - {p.name} ({p.program_type}): {p.official_url}")
    if res.coupon_queries:
        lines.append(f"Agent Queries: {', '.join(res.coupon_queries)}")
    if res.warnings:
        lines.append(f"Warnings:     {'; '.join(res.warnings)}")
    if res.error_detail:
        lines.append(f"Error:        {res.error_detail}")
    return "\n".join(lines)


def _read_batch_file(path: Path) -> list[str]:
    if not path.is_file():
        raise FileNotFoundError(f"Batch file not found: {path}")
    urls: list[str] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        urls.append(stripped)
    return urls


async def _run(
    urls: list[str],
    *,
    is_batch: bool,
    use_browser: bool,
    respect_robots: bool,
    use_api_fallback: bool,
    check_coupons: bool,
    verify_coupons_in_cart: bool,
) -> list[PriceCheckResult]:
    try:
        if not is_batch:
            return [await engine.check_url(
                urls[0],
                use_browser=use_browser,
                respect_robots=respect_robots,
                use_api_fallback=use_api_fallback,
                check_coupons=check_coupons,
                verify_coupons_in_cart=verify_coupons_in_cart,
            )]

        results: list[PriceCheckResult] = []
        for start in range(0, len(urls), 20):
            chunk = urls[start : start + 20]
            results.extend(
                await engine.check_urls(
                    chunk,
                    use_browser=use_browser,
                    respect_robots=respect_robots,
                    use_api_fallback=use_api_fallback,
                    check_coupons=check_coupons,
                    verify_coupons_in_cart=verify_coupons_in_cart,
                )
            )
        return results
    finally:
        shutdown_fn = getattr(engine, "shutdown", None)
        if callable(shutdown_fn):
            await shutdown_fn()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m price_tracker.cli",
        description="Check live price and stock information for one or more product URLs.",
    )
    parser.add_argument("url", nargs="?", help="Product URL to check.")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Emit JSON output.")
    parser.add_argument("--no-browser", action="store_true", help="Disable Playwright browser fallback.")
    parser.add_argument("--ignore-robots", action="store_true", help="Ignore robots.txt restrictions.")
    parser.add_argument("--batch", type=Path, metavar="FILE", help="Text file with one URL per line.")
    parser.add_argument("--no-api-fallback", action="store_true", help="Disable API fallback.")
    parser.add_argument("--coupons", action="store_true", help="Discover and verify coupons and store loyalty programs.")
    parser.add_argument("--verify-cart", action="store_true", help="Try verifying coupons in browser guest cart.")
    parser.add_argument("--sync-db", action="store_true", help="Run database sync of due offers.")
    parser.add_argument("--limit", type=int, default=200, help="Limit for database sync.")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.sync_db:
        adapter = LurkPostgresAdapter()
        summary = asyncio.run(adapter.sync_due_offers(limit=args.limit))
        print("Database sync summary:")
        print(json.dumps(summary, indent=2, ensure_ascii=False))
        return 0

    if args.batch is not None and args.url is not None:
        parser.error("Provide either a single URL or --batch FILE, not both.")
    if args.batch is None and args.url is None:
        parser.error("Provide a URL or --batch FILE.")

    if args.batch is not None:
        try:
            urls = _read_batch_file(args.batch)
        except FileNotFoundError as exc:
            print(str(exc), file=sys.stderr)
            return 1
        if not urls:
            print("Batch file contains no URLs.", file=sys.stderr)
            return 1
        is_batch = True
    else:
        urls = [args.url.strip()]
        is_batch = False

    results = asyncio.run(
        _run(
            urls,
            is_batch=is_batch,
            use_browser=not args.no_browser,
            respect_robots=not args.ignore_robots,
            use_api_fallback=not args.no_api_fallback,
            check_coupons=args.coupons,
            verify_coupons_in_cart=args.verify_cart,
        )
    )

    if args.as_json:
        payload = (
            [r.model_dump(mode="json") for r in results]
            if is_batch
            else results[0].model_dump(mode="json")
        )
        print(json.dumps(payload, indent=2, ensure_ascii=False))
    else:
        print("\n---\n".join(format_result_human(r) for r in results))

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
