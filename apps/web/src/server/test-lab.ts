import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "./db";
import { createCapture } from "./captures";
import { HttpError } from "./api/http";
import { fetchProductPage } from "./live/fetch";
import { hostOf } from "./live/store";
import { SUPPORTED_STORES, supportedStore } from "./live/stores";

/**
 * Test page (/test): paste a store URL, the server reads it like the extension would, saves it, and the
 * normal pipeline searches other stores. The view shows every tracked store and its full price log.
 */

export async function trackFromUrl(url: string, comment: string | null): Promise<{ missionId: string; revision: number; created: boolean }> {
  if (!supportedStore(url)) {
    throw new HttpError(422, "store_not_supported", `${hostOf(url)} isn't supported yet. Paste a product page from: ${SUPPORTED_STORES.map((s) => s.host).join(", ")}.`);
  }
  const page = await fetchProductPage(url.trim());
  if (!page.ok) throw new HttpError(422, page.reason, `Couldn't read that page (${page.reason.replace(/_/g, " ")}: ${page.detail}). Try a product page from another store.`);
  if (page.notModified) throw new HttpError(422, "not_modified", "The store answered 'not modified'; try again.");
  const p = page.product;
  const r = await createCapture({
    url: page.finalUrl,
    title: p.title,
    brand: p.brand ?? null,
    model: p.model,
    gtin: p.gtin,
    imageUrl: p.imageUrl,
    price: p.price,
    currency: p.currency,
    comment: comment?.trim() || null,
    details: { ...p.details, sku: p.sku ?? p.details.sku ?? null, availability: p.availability ?? p.details.availability ?? null },
    extraction: p.extraction,
    // Same page + comment within a minute = the same save.
    idempotencyKey: `test:${page.finalUrl}:${comment ?? ""}:${new Date().toISOString().slice(0, 16)}`.slice(0, 200),
  });
  return { missionId: r.missionId, revision: r.revision, created: r.created };
}

export interface LabObservation {
  at: string;
  price: number;
  shipping: number | null;
  inStock: boolean | null;
  source: string;
}

export interface LabStore {
  offerId: string;
  store: string;
  title: string;
  url: string;
  role: "original" | "exact" | "alternative";
  matchConfidence: string | null;
  status: string;
  failCount: number;
  lastError: string | null;
  lastCheckedAt: string | null;
  nextCheckAt: string;
  observations: LabObservation[];
}

export interface LabView {
  missionId: string;
  title: string;
  savedUrl: string;
  savedPrice: number | null;
  comment: string | null;
  createdAt: string;
  state: string;
  researchStatus: string;
  liveSearchedAt: string | null;
  recommendation: { type: string; headline: string } | null;
  stores: LabStore[];
  unverified: { store: string; title: string; url: string; serpPrice: number | null; reason: string }[];
}

export async function labMissions(limit = 15) {
  const db = await getDb();
  const missions = await db.select().from(schema.missions).orderBy(desc(schema.missions.createdAt)).limit(limit);
  if (!missions.length) return [];
  const captures = new Map((await db.select().from(schema.captures).where(inArray(schema.captures.id, missions.map((m) => m.captureId)))).map((c) => [c.id, c]));
  return missions.map((m) => ({ id: m.id, title: captures.get(m.captureId)?.title ?? "(unknown)", store: hostOf(captures.get(m.captureId)?.url ?? ""), createdAt: m.createdAt, researchStatus: m.researchStatus }));
}

export async function labView(missionId: string): Promise<LabView | null> {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
  if (!m) return null;
  const [c] = await db.select().from(schema.captures).where(eq(schema.captures.id, m.captureId)).limit(1);
  const tracked = await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, missionId));
  const ids = tracked.map((t) => t.offerId);
  const offers = new Map((ids.length ? await db.select().from(schema.offers).where(inArray(schema.offers.id, ids)) : []).map((o) => [o.id, o]));
  const obs = ids.length ? await db.select().from(schema.priceObservations).where(inArray(schema.priceObservations.offerId, ids)).orderBy(asc(schema.priceObservations.seq)) : [];
  const [rec] = await db.select().from(schema.recommendations).where(eq(schema.recommendations.missionId, missionId)).orderBy(desc(schema.recommendations.createdAt)).limit(1);
  const unverified = await db.select().from(schema.unverifiedOffers).where(eq(schema.unverifiedOffers.missionId, missionId));
  const roleOrder = { original: 0, exact: 1, alternative: 2 } as const;
  const stores: LabStore[] = tracked
    .map((t) => {
      const o = offers.get(t.offerId);
      return {
        offerId: t.offerId,
        store: o?.retailer ?? "?",
        title: o?.title ?? "?",
        url: o?.url ?? "",
        role: t.role,
        matchConfidence: t.matchConfidence,
        status: t.status,
        failCount: t.failCount,
        lastError: t.lastError,
        lastCheckedAt: t.lastCheckedAt,
        nextCheckAt: t.nextCheckAt,
        observations: obs.filter((x) => x.offerId === t.offerId).map((x) => ({ at: x.observedAt, price: x.price, shipping: x.shipping, inStock: x.inStock, source: x.source })),
      };
    })
    .sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || (a.observations.at(-1)?.price ?? Infinity) - (b.observations.at(-1)?.price ?? Infinity));
  return {
    missionId: m.id,
    title: c?.title ?? "(unknown)",
    savedUrl: c?.url ?? "",
    savedPrice: c?.price ?? null,
    comment: c?.rawComment ?? null,
    createdAt: m.createdAt,
    state: m.state,
    researchStatus: m.researchStatus,
    liveSearchedAt: m.liveSearchedAt,
    recommendation: rec ? { type: rec.type, headline: rec.headline } : null,
    stores,
    unverified: unverified.map((u) => ({ store: u.store, title: u.title, url: u.url, serpPrice: u.serpPrice, reason: u.reason })),
  };
}
