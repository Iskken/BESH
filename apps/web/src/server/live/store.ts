import { and, desc, eq, sql } from "drizzle-orm";
import type { ExtractedProduct } from "@lurk/shared";
import { getDb, schema, type Db } from "../db";
import { newId, nowIso } from "../ids";
import { productKey, type MatchConfidence } from "./identity";

/** DB helpers for live tracking (architecture §6.8). price_observations stays append-only. */

/** Tracked pages are rechecked every 12 h; the agent's 5-minute tick picks up rows as they come due. */
export const recheckHours = () => Number(process.env.LIVE_RECHECK_HOURS ?? 12);
const HOUR = 60 * 60 * 1000;
export const OBSERVATION_REFRESH_MS = 24 * HOUR;

/** now + LIVE_RECHECK_HOURS ± 30 min, so rows spread out over the agent's ticks. */
export function nextCheckAt(now = Date.now(), random = Math.random): string {
  const jitter = (random() * 2 - 1) * 30 * 60 * 1000;
  return new Date(now + recheckHours() * HOUR + jitter).toISOString();
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

type Tx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

/** One offer row per store page (canonical URL). Returns its id. */
export async function upsertPageOffer(
  p: Pick<ExtractedProduct, "title" | "brand" | "model" | "gtin" | "sku" | "size" | "color" | "imageUrl" | "canonicalUrl">,
  source: "live" | "captured",
  db?: Tx,
): Promise<string> {
  const d = db ?? (await getDb());
  const [existing] = await d.select({ id: schema.offers.id }).from(schema.offers).where(eq(schema.offers.canonicalUrl, p.canonicalUrl)).limit(1);
  const k = productKey({ title: p.title, brand: p.brand, model: p.model, gtin: p.gtin, sku: p.sku, size: p.size, color: p.color });
  const fields = {
    title: p.title,
    brand: p.brand,
    model: p.model,
    gtin: p.gtin,
    imageUrl: p.imageUrl,
    variant: { family: k.family, sizeMm: k.sizeMm, colors: k.colors, partNumbers: k.partNumbers, bundle: k.bundle, sku: p.sku ?? null },
  };
  if (existing) {
    await d.update(schema.offers).set(fields).where(eq(schema.offers.id, existing.id));
    return existing.id;
  }
  const id = newId("off");
  await d.insert(schema.offers).values({
    id,
    ...fields,
    category: "live",
    capabilities: [],
    specs: {},
    retailer: hostOf(p.canonicalUrl),
    url: p.canonicalUrl,
    canonicalUrl: p.canonicalUrl,
    condition: "new",
    source,
    notes: null,
  });
  return id;
}

/**
 * A price a store page could really show (whole units, below 1 billion). Placeholders like 9 999 999 999
 * ("call for price") are no price at all, and would overflow the integer column.
 */
export const MAX_PRICE = 999_999_999;
export const plausiblePrice = (n: number | null | undefined): n is number => n != null && Number.isSafeInteger(n) && n > 0 && n <= MAX_PRICE;

export interface Reading {
  price: number;
  shipping: number | null;
  inStock: boolean | null;
}

/**
 * Append an observation only when price, stock or shipping changed, or the last one is older than 24 h.
 * Returns whether a row was written and whether anything changed.
 */
export async function recordObservation(offerId: string, r: Reading, source: "live" | "captured", db?: Tx, now = Date.now()): Promise<{ written: boolean; changed: boolean }> {
  if (!plausiblePrice(r.price)) return { written: false, changed: false };
  // An unreadable delivery cost is unknown, not a reason to drop the price.
  if (r.shipping != null && r.shipping !== 0 && !plausiblePrice(r.shipping)) r = { ...r, shipping: null };
  const d = db ?? (await getDb());
  const [last] = await d.select().from(schema.priceObservations).where(eq(schema.priceObservations.offerId, offerId)).orderBy(desc(schema.priceObservations.seq)).limit(1);
  const changed = !last || last.price !== r.price || last.shipping !== r.shipping || last.inStock !== r.inStock;
  const old = !last || now - Date.parse(last.observedAt) >= OBSERVATION_REFRESH_MS;
  if (!changed && !old) return { written: false, changed: false };
  await d.insert(schema.priceObservations).values({
    id: newId("obs"),
    offerId,
    price: r.price,
    shipping: r.shipping,
    inStock: r.inStock,
    observedAt: new Date(now).toISOString(),
    source,
    seq: sql`(select coalesce(max(${schema.priceObservations.seq}), 0) + 1 from ${schema.priceObservations})`,
  });
  return { written: true, changed };
}

export const readingOf = (p: Pick<ExtractedProduct, "price" | "shipping" | "availability">): Reading | null =>
  !plausiblePrice(p.price)
    ? null
    : { price: p.price, shipping: p.shipping, inStock: p.availability === "in_stock" || p.availability === "limited" ? true : p.availability === "out_of_stock" ? false : null };

/** Track an offer for a mission. Never downgrades a user confirmation or the original page. */
export async function trackOffer(
  missionId: string,
  offerId: string,
  role: "original" | "exact" | "alternative",
  confidence: MatchConfidence | null,
  db?: Tx,
): Promise<"created" | "updated"> {
  const d = db ?? (await getDb());
  const [existing] = await d
    .select()
    .from(schema.trackedOffers)
    .where(and(eq(schema.trackedOffers.missionId, missionId), eq(schema.trackedOffers.offerId, offerId)))
    .limit(1);
  if (existing) {
    if (existing.role === "original" || existing.matchConfidence === "user_confirmed") return "updated";
    await d.update(schema.trackedOffers).set({ role, matchConfidence: confidence }).where(eq(schema.trackedOffers.id, existing.id));
    return "updated";
  }
  const now = nowIso();
  await d
    .insert(schema.trackedOffers)
    .values({ id: newId("trk"), missionId, offerId, role, matchConfidence: confidence, status: "ok", lastCheckedAt: now, nextCheckAt: nextCheckAt(), createdAt: now })
    .onConflictDoNothing();
  return "created";
}
