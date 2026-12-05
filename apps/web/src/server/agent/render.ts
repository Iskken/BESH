import { format, huf } from "@lurk/shared";
import type { AgentContext, OfferFact } from "./context";

/**
 * The LLM writes replies with placeholders instead of numbers. Code fills them in from offer data:
 *   {{total:OFFER_ID}}   price + shipping, or "price + unknown shipping"
 *   {{price:OFFER_ID}}   item price only
 *   {{low60:OFFER_ID}}   lowest price in the last 60 days
 *   {{saving:OFFER_ID}}  saved listing total minus this offer's total (identical product only)
 *   {{shop:OFFER_ID}}    retailer name
 *   {{link:OFFER_ID}}    offer URL
 */

const TOKEN = /\{\{(total|price|low60|saving|shop|link):([A-Za-z0-9_:\-]+)\}\}/g;
/** Money written by the model itself (digits followed by a currency word) is not allowed. */
const MODEL_MONEY = /\d[\d\s.,  ]*\s?(ft|huf|forint|eur|€|\$)/i;

export const money = (n: number) => format(huf(n));

export function offerIndex(ctx: AgentContext): Map<string, { offer: OfferFact; saved: OfferFact | null }> {
  const m = new Map<string, { offer: OfferFact; saved: OfferFact | null }>();
  for (const i of ctx.items) {
    const saved = i.offers.find((o) => o.kind === "saved") ?? null;
    for (const o of i.offers) m.set(o.id, { offer: o, saved });
  }
  return m;
}

/** Problems with a model-written text: invented money, raw URLs, unknown offer IDs. */
export function checkTemplate(text: string, ids: ReadonlySet<string>): string | null {
  if (MODEL_MONEY.test(text.replace(TOKEN, ""))) return "reply states a price itself; use {{total:ID}} tokens";
  if (/https?:\/\//i.test(text.replace(TOKEN, ""))) return "reply contains a URL; use {{link:ID}}";
  for (const [, , id] of text.matchAll(TOKEN)) if (!ids.has(id)) return `unknown offer id ${id}`;
  return null;
}

export function renderTemplate(text: string, idx: ReturnType<typeof offerIndex>): string {
  return text.replace(TOKEN, (_, kind: string, id: string) => {
    const hit = idx.get(id);
    if (!hit) return "(unknown offer)";
    const { offer: o, saved } = hit;
    switch (kind) {
      case "total":
        if (o.price == null) return "an unknown price";
        return o.shipping == null ? `${money(o.price)} + unknown shipping` : `${money(o.price + o.shipping)} incl. shipping`;
      case "price":
        return o.price == null ? "an unknown price" : money(o.price);
      case "low60":
        return o.stats ? money(o.stats.low60) : "unknown (no price history)";
      case "saving": {
        if (o.kind === "substitute") return "(not comparable: different product)";
        if (o.total == null || saved?.total == null) return "an unknown amount (total not fully known)";
        const d = saved.total - o.total;
        return d > 0 ? money(d) : "nothing";
      }
      case "shop":
        return o.retailer;
      case "link":
        return o.url;
    }
    return "";
  });
}
