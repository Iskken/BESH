from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

FetchStatus = Literal[
    "ok",
    "no_product_data",
    "not_found",
    "blocked_robots",
    "blocked_antibot",
    "timeout",
    "error",
]

Availability = Literal[
    "in_stock",
    "out_of_stock",
    "preorder",
    "limited",
    "unknown",
]


class FieldEvidence(BaseModel):
    source: str | None = None
    confidence: Literal["high", "medium", "low", "none"] = "none"
    raw_value: str | None = None


CouponStatus = Literal[
    "confirmed_in_cart",
    "found_unverified",
    "requires_account",
    "rejected",
    "expired",
    "not_applicable",
]

ProgramType = Literal[
    "loyalty_club",
    "newsletter",
    "student",
    "first_order",
    "app_only",
    "cashback",
    "other",
]

class CouponInfo(BaseModel):
    code: str
    discount_text: str | None = None
    min_spend: float | None = None
    expires_at: str | None = None
    source_url: str | None = None
    raw_snippet: str | None = None
    status: CouponStatus = "found_unverified"
    active: bool = True
    discounted_price: float | None = None
    checked_note: str | None = None

class StoreProgramInfo(BaseModel):
    name: str
    program_type: ProgramType = "other"
    benefit_text: str | None = None
    official_url: str
    active: bool = True
    checked_note: str | None = None

class CouponCheckSummary(BaseModel):
    url: str
    retailer: str
    queries: list[str] = Field(default_factory=list)
    coupons: list[CouponInfo] = Field(default_factory=list)
    programs: list[StoreProgramInfo] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class PriceCheckResult(BaseModel):
    url: str
    final_url: str
    canonical_url: str | None = None
    retailer: str
    title: str | None = None
    status: FetchStatus
    http_status: int | None = None
    fetch_method: Literal["http", "playwright", "api_fallback", "none"] = "none"
    elapsed_ms: int = 0
    price: float | None = None
    price_int: int | None = None
    currency: str | None = None
    in_stock: bool | None = None
    availability: Availability = "unknown"
    shipping: float | None = None
    price_evidence: FieldEvidence = Field(default_factory=FieldEvidence)
    stock_evidence: FieldEvidence = Field(default_factory=FieldEvidence)
    warnings: list[str] = Field(default_factory=list)
    error_detail: str | None = None
    etag: str | None = None
    last_modified: str | None = None
    checked_at: str
    coupons: list[CouponInfo] = Field(default_factory=list)
    programs: list[StoreProgramInfo] = Field(default_factory=list)
    coupon_queries: list[str] = Field(default_factory=list)


def availability_to_in_stock(availability: Availability) -> bool | None:
    """Map Availability enum to tri-state in_stock boolean."""
    if availability in ("in_stock", "limited"):
        return True
    if availability == "out_of_stock":
        return False
    return None
