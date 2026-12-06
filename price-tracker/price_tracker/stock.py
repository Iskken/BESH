from __future__ import annotations

import re
import unicodedata
from typing import Any

from .models import Availability, availability_to_in_stock

_SCHEMA_MAP: dict[str, Availability] = {
    "instock": "in_stock",
    "onlineonly": "in_stock",
    "outofstock": "out_of_stock",
    "soldout": "out_of_stock",
    "discontinued": "out_of_stock",
    "oos": "out_of_stock",
    "preorder": "preorder",
    "presale": "preorder",
    "backorder": "preorder",
    "limitedavailability": "limited",
    "instoreonly": "limited",
}

# Negative phrases MUST be checked before positive phrases.
_OUT_OF_STOCK_PATTERNS: list[re.Pattern[str]] = [
    re.compile(p)
    for p in (
        # Hungarian
        r"\belfogyott\b",
        r"\bnincs\s+raktaron\b",
        r"\bnincs\s+keszleten\b",
        r"\bnem\s+elerheto\b",
        r"\bnem\s+kaphato\b",
        r"\batmenetileg\s+nem\b",
        r"\bkifutott\b",
        r"\bmegszunt\b",
        r"\bjelenleg\s+nem\s+rendelheto\b",
        # English
        r"\bout\s+of\s+stock\b",
        r"\bsold\s+out\b",
        r"\bcurrently\s+unavailable\b",
        r"\btemporarily\s+out\s+of\s+stock\b",
        r"\bunavailable\b",
        r"\bdiscontinued\b",
        r"\bno\s+longer\s+available\b",
    )
]

_PREORDER_PATTERNS: list[re.Pattern[str]] = [
    re.compile(p)
    for p in (
        # Hungarian
        r"\belorendelheto\b",
        r"\brendelesre\b",
        r"\bhamarosan\s+erkezik\b",
        r"\bbeszerzes\s+alatt\b",
        # English
        r"\bpre[\s-]*order\b",
        r"\bback[\s-]*order\b",
    )
]

_LIMITED_PATTERNS: list[re.Pattern[str]] = [
    re.compile(p)
    for p in (
        # Hungarian
        r"\bkulso\s+raktaron\b",
        r"\butolso\s+darab\b",
        r"\bcsak\s+uzletben\b",
        r"\bszallitoi\s+raktaron\b",
        # English
        r"\blow\s+stock\b",
        r"\bonly\s+\d+\s+left\b",
        r"\bin[\s-]+store\s+only\b",
        r"\blimited\s+availability\b",
    )
]

_IN_STOCK_PATTERNS: list[re.Pattern[str]] = [
    re.compile(p)
    for p in (
        # Hungarian
        r"\braktaron\b",
        r"\bkeszleten\b",
        r"\bazonnal\s+elerheto\b",
        r"\bazonnal\s+atveheto\b",
        r"\bazonnal\s+szallithato\b",
        # English
        r"\bin\s+stock\b",
        r"\bavailable\b",
        r"\bships\s+today\b",
    )
]


def _fold_text(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    stripped = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", stripped).strip().lower()


def normalize_availability(value: Any) -> tuple[Availability, bool | None]:
    """Normalize schema.org URI/token or HU/EN stock phrase into (Availability, in_stock)."""
    if isinstance(value, list):
        for item in value:
            avail, in_stock = normalize_availability(item)
            if avail != "unknown":
                return (avail, in_stock)
        return ("unknown", None)

    if not isinstance(value, str):
        return ("unknown", None)

    raw = value.strip()
    if not raw:
        return ("unknown", None)

    # Check schema.org URIs and tokens first.
    schema_key = re.sub(r"^https?://schema\.org/", "", raw, flags=re.IGNORECASE)
    schema_key = re.sub(r"[\s_-]+", "", schema_key).lower()
    if schema_key in _SCHEMA_MAP:
        avail = _SCHEMA_MAP[schema_key]
        return (avail, availability_to_in_stock(avail))

    folded = _fold_text(raw)

    # Check negative phrases BEFORE positive ones.
    for pat in _OUT_OF_STOCK_PATTERNS:
        if pat.search(folded):
            return ("out_of_stock", False)

    for pat in _PREORDER_PATTERNS:
        if pat.search(folded):
            return ("preorder", None)

    for pat in _LIMITED_PATTERNS:
        if pat.search(folded):
            return ("limited", True)

    for pat in _IN_STOCK_PATTERNS:
        if pat.search(folded):
            return ("in_stock", True)

    return ("unknown", None)
