import { newId, nowIso } from "../ids";
import { getDb, schema } from "../db";

/**
 * "Share to Lurk": the user sends a product link to the bot (works from any phone browser or shopping app).
 * We read ONLY that one page, once, and only its standard product tags (JSON-LD Product, Open Graph,
 * product:price). Page text is untrusted data and never goes to the LLM except the product title, which is
 * treated as untrusted like every other title. Prices are kept only when they're in HUF (unknown otherwise).
 */

export interface SharedProduct {
  url: string;
  title: string;
  /** False when the shop blocked the read (bot check) or the page had no product data. */
  readOk?: boolean;
  brand: string | null;
  imageUrl: string | null;
  price: number | null;
}

const URL_RE = /https?:\/\/[^\s<>"']+/i;

export function findLink(text: string): string | null {
  const m = text.match(URL_RE);
  if (!m) return null;
  try {
    const u = new URL(m[0].replace(/[).,!?]+$/, ""));
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The rest of the message besides the link (often the reason: "for my trip https://…"). */
export function textBesidesLink(text: string): string {
  return text.replace(URL_RE, " ").replace(/\s+/g, " ").trim();
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;/g, "'").trim();

function meta(html: string, prop: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return content ? decode(content) : null;
}

function wholeForints(raw: unknown): number | null {
  if (raw == null) return null;
  const n = Number(String(raw).replace(/[^\d.,]/g, "").replace(/\s/g, "").replace(/,(\d{1,2})$/, ".$1").replace(/[.,](?=\d{3}\b)/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

const BLOCKED = /attention required|just a moment|access denied|are you a robot|captcha|cloudflare|forbidden|not found|^error\b|robot check/i;

/** Pure: pull product fields out of a page's HTML. */
export function parseProduct(html: string, url: string): SharedProduct {
  let title: string | null = null;
  let brand: string | null = null;
  let imageUrl: string | null = null;
  let price: number | null = null;

  // JSON-LD Product (most shops have it).
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1].trim());
      const nodes: unknown[] = Array.isArray(data) ? data : data["@graph"] ? data["@graph"] : [data];
      const p = nodes.find((n) => {
        const t = (n as { "@type"?: unknown })["@type"];
        return t === "Product" || (Array.isArray(t) && t.includes("Product"));
      }) as Record<string, any> | undefined;
      if (!p) continue;
      title ??= typeof p.name === "string" ? decode(p.name) : null;
      brand ??= typeof p.brand === "string" ? p.brand : typeof p.brand?.name === "string" ? p.brand.name : null;
      const img = Array.isArray(p.image) ? p.image[0] : p.image;
      imageUrl ??= typeof img === "string" ? img : typeof img?.url === "string" ? img.url : null;
      const offers = Array.isArray(p.offers) ? p.offers[0] : p.offers;
      const currency = String(offers?.priceCurrency ?? "").toUpperCase();
      const amount = offers?.price ?? offers?.lowPrice;
      if (price == null && currency === "HUF") price = wholeForints(amount);
    } catch {
      // Broken JSON-LD: ignore.
    }
  }
  title ??= meta(html, "og:title") ?? decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "") ?? null;
  imageUrl ??= meta(html, "og:image");
  if (price == null && (meta(html, "product:price:currency") ?? meta(html, "og:price:currency"))?.toUpperCase() === "HUF")
    price = wholeForints(meta(html, "product:price:amount") ?? meta(html, "og:price:amount"));

  const host = new URL(url).hostname.replace(/^www\./, "");
  // Bot checks / error pages (Cloudflare etc.) are not product data.
  const blocked = !title || BLOCKED.test(title);
  return {
    url,
    title: (blocked ? `Item from ${host}` : title!).slice(0, 200),
    readOk: !blocked,
    brand: blocked ? null : (brand?.slice(0, 100) ?? null),
    imageUrl: blocked ? null : imageUrl,
    price: blocked ? null : price,
  };
}

/** Fetch the one shared page (8 s, 3 MB max) and parse it. Falls back to a title from the address. */
export async function readSharedLink(url: string): Promise<SharedProduct> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LurkBot/1.0; +wishlist link preview)", Accept: "text/html" },
    });
    clearTimeout(t);
    if (!res.ok) return parseProduct("", url);
    const html = (await res.text()).slice(0, 3_000_000);
    return parseProduct(html, res.url || url);
  } catch {
    return parseProduct("", url);
  }
}

/** Save a shared product like the extension does (capture + mission). Returns the mission id. */
export async function saveSharedProduct(userId: string, p: SharedProduct, comment: string | null): Promise<string> {
  const db = await getDb();
  const now = nowIso();
  const captureId = newId("cap");
  const missionId = newId("mis");
  await db.transaction(async (tx) => {
    await tx.insert(schema.captures).values({
      id: captureId, userId, url: p.url, canonicalUrl: p.url.split("#")[0], title: p.title, brand: p.brand, model: null, gtin: null,
      imageUrl: p.imageUrl, price: p.price, currency: p.price != null ? "HUF" : null, rawComment: comment?.trim() || null, details: null,
      extraction: { source: "telegram-share" }, idempotencyKey: `share_${captureId}`, createdAt: now,
    });
    await tx.insert(schema.missions).values({ id: missionId, userId, captureId, state: "active", researchStatus: "idle", revision: 1, createdAt: now, updatedAt: now });
  });
  return missionId;
}
