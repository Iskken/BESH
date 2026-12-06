from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from urllib.parse import urlparse
import httpx

from price_tracker import config

logger = logging.getLogger(__name__)


@dataclass
class CouponPlan:
    coupon_queries: list[str] = field(default_factory=list)
    program_queries: list[str] = field(default_factory=list)
    reason: str = ""


def fallback_coupon_plan(host: str, title: str | None = None) -> CouponPlan:
    """Deterministic Hungarian/international fallback queries."""
    clean_host = host.removeprefix("www.").split(".")[0]
    is_hu = host.endswith(".hu")

    coupon_queries: list[str] = []
    program_queries: list[str] = []

    if is_hu:
        coupon_queries.append(f"{clean_host} kuponkód 2026")
        coupon_queries.append(f"{host} promo code kedvezmény")
        if title:
            # take first 3 words of title
            short_title = " ".join(title.split()[:3])
            coupon_queries.append(f"{clean_host} {short_title} kupon")
        
        program_queries.append(f"{host} hűségprogram klub kedvezmény hírlevél")
        program_queries.append(f"{host} diák kedvezmény klub")
    else:
        coupon_queries.append(f"{clean_host} promo code 2026")
        coupon_queries.append(f"{host} coupon discount")
        if title:
            short_title = " ".join(title.split()[:3])
            coupon_queries.append(f"{clean_host} {short_title} coupon")

        program_queries.append(f"{host} loyalty club student discount newsletter")

    # cap at 2 each
    return CouponPlan(
        coupon_queries=coupon_queries[:2],
        program_queries=program_queries[:2],
        reason="Fallback deterministic query planner",
    )


def _validate_and_clean_queries(queries: list[str], max_count: int = 2) -> list[str]:
    cleaned: list[str] = []
    for q in queries:
        if not isinstance(q, str):
            continue
        q_str = q.strip()
        if not q_str:
            continue
        # Drop site: operators or URLs
        if "site:" in q_str.lower() or "http://" in q_str.lower() or "https://" in q_str.lower():
            continue
        # Enforce max 8 words
        words = q_str.split()
        if len(words) > 8:
            q_str = " ".join(words[:8])
        if q_str not in cleaned:
            cleaned.append(q_str)
        if len(cleaned) >= max_count:
            break
    return cleaned


async def plan_coupon_queries(url: str, title: str | None = None) -> CouponPlan:
    parsed = urlparse(url)
    host = parsed.netloc or parsed.path
    if not host:
        host = url

    api_key = config.get_setting("OPENAI_API_KEY")
    llm_provider = config.get_setting("LLM_PROVIDER")
    if not api_key or llm_provider == "fake":
        return fallback_coupon_plan(host, title)

    model = config.get_setting("LLM_MODEL") or "gpt-5-mini"
    
    system_prompt = (
        "You are an expert e-commerce coupon and loyalty program planning assistant. "
        "Generate concise Google search queries in the store's market language (Hungarian for .hu domains) "
        "to find official promo codes, discount vouchers, and store loyalty/membership/newsletter/student/first-order discount programs. "
        "CRITICAL RULES: Never invent coupon codes or prices. Do NOT use 'site:' operators. Keep queries under 8 words. "
        "Return strictly JSON matching the requested schema."
    )

    user_message = f"Store URL: {url}\nStore Host: {host}\nProduct Title: {title or 'Unknown'}"

    schema = {
        "type": "object",
        "properties": {
            "coupon_queries": {
                "type": "array",
                "items": {"type": "string"},
                "description": "At most 2 concise search queries for promo codes and coupons.",
            },
            "program_queries": {
                "type": "array",
                "items": {"type": "string"},
                "description": "At most 2 concise search queries for loyalty clubs, newsletter, student, or first-order programs.",
            },
            "reason": {
                "type": "string",
                "description": "Brief explanation of the query strategy.",
            },
        },
        "required": ["coupon_queries", "program_queries", "reason"],
        "additionalProperties": False,
    }

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "coupon_plan",
                "strict": True,
                "schema": schema,
            },
        },
    }

    if model.startswith("gpt-5") or model.startswith("o"):
        payload["reasoning_effort"] = "low"
        payload["max_completion_tokens"] = 1800
    else:
        payload["max_completion_tokens"] = 600

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                json=payload,
                headers=headers,
            )
            if resp.status_code != 200:
                logger.warning(f"OpenAI coupon planner returned HTTP {resp.status_code}: {resp.text[:200]}")
                return fallback_coupon_plan(host, title)

            data = resp.json()
            choices = data.get("choices", [])
            if not choices:
                return fallback_coupon_plan(host, title)

            message = choices[0].get("message", {})
            content = message.get("content", "{}")
            parsed_json = json.loads(content)

            raw_coupons = parsed_json.get("coupon_queries", [])
            raw_programs = parsed_json.get("program_queries", [])
            reason = parsed_json.get("reason", "")

            coupon_queries = _validate_and_clean_queries(raw_coupons, max_count=2)
            program_queries = _validate_and_clean_queries(raw_programs, max_count=2)

            if not coupon_queries and not program_queries:
                return fallback_coupon_plan(host, title)

            return CouponPlan(
                coupon_queries=coupon_queries,
                program_queries=program_queries,
                reason=reason,
            )
    except Exception as e:
        logger.warning(f"Exception in plan_coupon_queries: {e}")
        return fallback_coupon_plan(host, title)
