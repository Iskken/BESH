from __future__ import annotations

import math
import re
import unicodedata
from typing import Any

# Currency token patterns mapped to canonical ISO 4217 codes.
_CURRENCY_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(?<![A-Za-z])(?:huf|forint|ft)(?![A-Za-z])", re.IGNORECASE), "HUF"),
    (re.compile(r"€|(?<![A-Za-z])eur(?![A-Za-z])", re.IGNORECASE), "EUR"),
    (re.compile(r"(?:us)?\$|(?<![A-Za-z])usd(?![A-Za-z])", re.IGNORECASE), "USD"),
    (re.compile(r"£|(?<![A-Za-z])gbp(?![A-Za-z])", re.IGNORECASE), "GBP"),
    (re.compile(r"(?<![A-Za-z])(?:kč|kc|czk)(?![A-Za-z])", re.IGNORECASE), "CZK"),
    (re.compile(r"(?<![A-Za-z])(?:zł|zl|pln)(?![A-Za-z])", re.IGNORECASE), "PLN"),
    (re.compile(r"(?<![A-Za-z])(?:lei|ron)(?![A-Za-z])", re.IGNORECASE), "RON"),
]

# Installment and financing indicators (checked on accent-folded lowercase text).
_INSTALLMENT_RE = re.compile(
    r"(?:\bhavi\b|/ho\b|\breszlet|\btorleszt|\bthm\b|\bper\s+month\b|/mo\b|/month\b)",
    re.IGNORECASE,
)

# Unit price indicators (e.g. "ft/kg", "ft/db", "/l", "/m").
_UNIT_PRICE_RE = re.compile(
    r"(?:ft|huf|eur|€|\$|usd|£|gbp|kč|kc|czk|zł|zl|pln|lei|ron)?\s*/\s*(?:kg|db|l|m|g|dkg|ml|cm|mm|m2|m²|darab|liter|pcs|pc)\b",
    re.IGNORECASE,
)

_NUMBER_TOKEN_RE = re.compile(r"-?\d[\d\s\u00a0\u202f.,]*(?:[.,]-)?")


def _fold_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def normalize_currency(currency: str | None) -> str | None:
    """Normalize a currency symbol or code to uppercase ISO code when recognized."""
    if not currency or not isinstance(currency, str):
        return None
    cleaned = currency.strip()
    if not cleaned:
        return None
    for pat, code in _CURRENCY_PATTERNS:
        if pat.search(cleaned):
            return code
    if re.fullmatch(r"[A-Za-z]{3}", cleaned):
        return cleaned.upper()
    return None


def detect_currency(text: str) -> str | None:
    """Detect currency from a price string."""
    for pat, code in _CURRENCY_PATTERNS:
        if pat.search(text):
            return code
    return None


def _parse_number_token(token: str) -> float | None:
    token = token.strip()
    if not token or token.startswith("-"):
        return None
    # Strip trailing ",-" or ".-" (e.g. "12 990,- Ft")
    token = re.sub(r"[.,]-+$", "", token)
    # Remove whitespace and any non-digit/non-separator chars
    s = re.sub(r"[\s\u00a0\u202f]+", "", token)
    s = re.sub(r"[^\d.,]", "", s)
    # Strip leading/trailing separators (e.g. "12990,")
    s = s.strip(".,")
    if not s or not any(ch.isdigit() for ch in s):
        return None

    last_dot = s.rfind(".")
    last_comma = s.rfind(",")

    if last_dot >= 0 and last_comma >= 0:
        dec = "." if last_dot > last_comma else ","
        thou = "," if dec == "." else "."
        s = s.replace(thou, "").replace(dec, ".")
    elif last_comma >= 0 or last_dot >= 0:
        sep = "," if last_comma >= 0 else "."
        parts = s.split(sep)
        tail = parts[-1]
        # "12.990" / "12,990" / "1.234.567" -> thousands; "12990.5" / "12,99" -> decimal.
        if len(parts) > 2 or len(tail) == 3:
            s = "".join(parts)
        else:
            s = ".".join(parts)

    try:
        val = float(s)
    except ValueError:
        return None
    if not math.isfinite(val):
        return None
    return val


def parse_price(
    text_or_num: Any,
    default_currency: str | None = None,
    *,
    allow_zero: bool = False,
) -> tuple[float | None, str | None]:
    """Parse a price value (number or string) into (amount, currency_code)."""
    norm_default = normalize_currency(default_currency)

    if isinstance(text_or_num, bool) or text_or_num is None:
        return (None, None)

    if isinstance(text_or_num, (int, float)):
        val = float(text_or_num)
        if not math.isfinite(val) or (val < 0 if allow_zero else val <= 0):
            return (None, None)
        return (val, norm_default)

    if not isinstance(text_or_num, str):
        return (None, None)

    raw = text_or_num.strip()
    if not raw:
        return (None, None)

    folded = _fold_accents(raw)
    if _INSTALLMENT_RE.search(folded) or _UNIT_PRICE_RE.search(raw):
        return (None, None)

    currency = detect_currency(raw) or norm_default

    matches = list(_NUMBER_TOKEN_RE.finditer(raw))
    if not matches:
        return (None, None)

    # Reject explicit negative numbers
    if matches[0].group(0).strip().startswith("-"):
        return (None, None)

    val = _parse_number_token(matches[0].group(0))
    if val is None or (val < 0 if allow_zero else val <= 0):
        return (None, None)

    return (val, currency)
