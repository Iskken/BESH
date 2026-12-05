import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "./db";
import type { TrackConfig } from "./db/schema";
import { createCapture } from "./captures";
import { HttpError } from "./api/http";
import { fetchProductPage } from "./live/fetch";
import { hostOf } from "./live/store";
import { supportedStore } from "./live/stores";
import { cleanTitle, nameFromUrl } from "./live/product-name";

/**
 * Test page (/test): paste a store URL, the server reads it like the extension would, saves it, and the
 * normal pipeline searches other stores. The view shows every tracked store and its full price log.
 */

export interface TrackResult {
  missionId: string;
  revision: number;
  created: boolean;
  /** "store_page": a supported store's page, read and tracked. "name_search": only its name is used. */
  mode: "store_page" | "name_search";
  name: string;
  nameSource: "page" | "url" | "you";
  note: string | null;
}

/**
 * Start tracking from any product link. A supported store's page with a structured price is saved with
 * that price and tracked. Anything else (Facebook Marketplace, Amazon, Alza, a page without a structured
 * price) is only a starting point: we take the product's name (yours, the page's, or the URL's) and search
 * the supported stores for it. Prices always come from the supported stores' own pages.
 */
export async function trackFromUrl(url: string, comment: string | null, given: { name?: string | null; price?: number | null } = {}): Promise<TrackResult> {
  const supported = supportedStore(url);
  // Only fetch pages we're allowed to: supported stores, and others politely (robots.txt, no logins).
  const page = await fetchProductPage(url.trim());
  const host = hostOf(url);
  const userName = given.name?.trim() || null;

  if (supported && page.ok && !page.notModified) {
    const p = page.product;
    const r = await createCapture({
      url: page.finalUrl,
      title: userName ?? p.title,
      brand: p.brand ?? null,
      model: p.model,
      gtin: p.gtin,
      imageUrl: p.imageUrl,
      price: p.price,
      currency: p.currency,
      comment: comment?.trim() || null,
      details: { ...p.details, sku: p.sku ?? p.details.sku ?? null, availability: p.availability ?? p.details.availability ?? null },
      extraction: p.extraction,
      idempotencyKey: key(page.finalUrl, comment),
    },
    { tracking: false },
    );
    return { ...r, mode: "store_page", name: userName ?? p.title, nameSource: userName ? "you" : "page", note: null };
  }

  const pageTitle = !page.ok ? ((page.titles ?? []).map((t) => cleanTitle(t, host)).find((t) => t) ?? null) : null;
  const fromUrl = nameFromUrl(url);
  const name = userName ?? pageTitle ?? fromUrl;
  if (!name) {
    throw new HttpError(422, "name_needed", `We can't read the product name from ${host}. Type the product name (e.g. "Garmin Venu 3") and we'll search the supported stores for it.`);
  }
  const why = supported
    ? `${host} didn't show a readable price on that page`
    : page.ok
      ? `${host} isn't one of the supported stores`
      : `${host} can't be read (${page.reason.replace(/_/g, " ")})`;
  const price = given.price != null && given.price > 0 ? Math.round(given.price) : null;
  const r = await createCapture(
    {
      url,
      title: name,
      brand: null,
      model: null,
      gtin: null,
      imageUrl: null,
      price,
      currency: price != null ? "HUF" : null,
      comment: comment?.trim() || null,
      details: null,
      extraction: { title: userName ? "manual" : "document", ...(price != null ? { price: "manual" } : {}) },
      idempotencyKey: key(url, `${comment ?? ""}|${name}`),
    },
    { trackPage: false, tracking: false },
  );
  return {
    ...r,
    mode: "name_search",
    name,
    nameSource: userName ? "you" : pageTitle ? "page" : "url",
    note: `${why}, so we search the supported stores for "${name}"${price != null ? " (price you entered)" : ""}.`,
  };
}

/** Same page + comment within a minute = the same save. */
const key = (url: string, extra: string | null) => `test:${url}:${extra ?? ""}:${new Date().toISOString().slice(0, 16)}`.slice(0, 200);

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
  tracking: boolean;
  trackConfig: TrackConfig | null;
  recommendation: { type: string; headline: string } | null;
  stores: LabStore[];
  unverified: { store: string; title: string; url: string; serpPrice: number | null; reason: string }[];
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
    tracking: m.tracking,
    trackConfig: m.trackConfig ?? null,
    recommendation: rec ? { type: rec.type, headline: rec.headline } : null,
    stores,
    unverified: unverified.map((u) => ({ store: u.store, title: u.title, url: u.url, serpPrice: u.serpPrice, reason: u.reason })),
  };
}

/**
 * "Start tracking" on /test: save the settings, drop already-found stores the settings exclude, and let
 * the daily job follow this mission from now on.
 */
export async function startTracking(missionId: string, cfg: TrackConfig): Promise<{ tracked: number }> {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
  if (!m) throw new HttpError(404, "not_found", "Mission not found");
  const config: TrackConfig = {
    alertDropPercent: Math.min(50, Math.max(1, Math.round(cfg.alertDropPercent ?? 10))),
    alternatives: cfg.alternatives ?? true,
    stores: cfg.stores?.length ? cfg.stores.filter((h) => supportedStore(h)) : null,
  };
  await db.update(schema.missions).set({ tracking: true, trackConfig: config, updatedAt: new Date().toISOString() }).where(eq(schema.missions.id, missionId));
  const rows = await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, missionId));
  const offers = new Map((rows.length ? await db.select().from(schema.offers).where(inArray(schema.offers.id, rows.map((r) => r.offerId))) : []).map((o) => [o.id, o]));
  for (const r of rows) {
    if (r.role === "original") continue;
    const host = supportedStore(offers.get(r.offerId)?.url ?? "")?.host;
    const excluded = (r.role === "alternative" && !config.alternatives) || (config.stores && (!host || !config.stores.includes(host)));
    if (excluded) await db.delete(schema.trackedOffers).where(eq(schema.trackedOffers.id, r.id));
  }
  const left = await db.select({ id: schema.trackedOffers.id }).from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, missionId));
  return { tracked: left.length };
}

export interface ResolvedAnchor {
  anchor: { title: string; brand: string | null; model: string | null; gtin: string | null; price: number | null; url: string | null; category: string | null };
  /** Photo and store of the pasted link, for display. */
  imageUrl: string | null;
  store: string;
  /** Where the name came from. */
  nameSource: "page" | "url" | "you";
  /** Whether the price came from the page (HUF, structured). */
  priceRead: boolean;
}

/**
 * The saved product for a search: read from the page when we can (name, HUF price, brand, GTIN),
 * otherwise only its name (page titles → URL → typed). Without a link, the typed name is the product.
 * Throws `name_needed` when there's no name at all.
 */
export async function resolveAnchor(url: string | null, typedName: string | null): Promise<ResolvedAnchor> {
  const name = typedName?.trim() || null;
  if (!url) {
    if (!name) throw new HttpError(422, "name_needed", "Paste a product link or type a product name.");
    return { anchor: { title: name, brand: null, model: null, gtin: null, price: null, url: null, category: null }, imageUrl: null, store: "", nameSource: "you", priceRead: false };
  }
  const page = await fetchProductPage(url.trim());
  const host = hostOf(url);
  if (page.ok && !page.notModified) {
    const p = page.product;
    return {
      anchor: { title: name ?? p.title, brand: p.brand, model: p.model, gtin: p.gtin, price: p.price, url: page.finalUrl, category: p.details.category ?? null },
      imageUrl: p.imageUrl,
      store: host,
      nameSource: name ? "you" : "page",
      priceRead: true,
    };
  }
  const pageTitle = !page.ok ? ((page.titles ?? []).map((t) => cleanTitle(t, host)).find((t) => t) ?? null) : null;
  const title = name ?? pageTitle ?? nameFromUrl(url);
  if (!title) throw new HttpError(422, "name_needed", `We can't read the product name from ${host}. Type the product name and search again.`);
  return {
    anchor: { title, brand: null, model: null, gtin: null, price: null, url, category: null },
    imageUrl: null,
    store: host,
    nameSource: name ? "you" : pageTitle ? "page" : "url",
    priceRead: false,
  };
}
