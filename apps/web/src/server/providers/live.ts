import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { logEvent } from "../log";
import { runPrompt } from "../llm/run";
import { deterministicQuery, searchQueryPrompt } from "../llm/prompts/search-query";
import { fetchProductPage, isNeverFetchHost } from "../live/fetch";
import { matchProducts, normalizeGtin, productKey, sameFamily, type MatchConfidence, type ProductIdentity } from "../live/identity";
import { productStores, searchShopping, searchStoreSites, SerpBudgetExceeded, type ShoppingCard, type StoreListing } from "../live/serpapi";
import { hostOf, readingOf, recordObservation, trackOffer, upsertPageOffer } from "../live/store";
import { shouldFetchStore, SUPPORTED_STORES, supportedStore, supportedStoreByName } from "../live/stores";
import { loadOffers } from "./fixture";
import { discoverWithSearch, saveSearchOutcome } from "../search/discover";
import { DataForSeoBudgetExceeded } from "../live/dataforseo";
import type { OfferProvider, OfferQuery, OfferWithLatestObservation } from "./types";

/**
 * LiveProvider (architecture §5.1, WP10): SerpApi Google Shopping (Hungary) → Immersive Product for
 * store links → each store's own page fetched and parsed. Only verified pages become offers;
 * prices, stock and shipping always come from the store page.
 */

const MAX_CARDS = 3;
const MAX_STORES = 12;
const MAX_ALTERNATIVES = 3;
const FETCH_CONCURRENCY = 4;
const MIN_RELEVANT_CARDS = 3;
/** site: filters per Google query (Google caps query length at 32 words). */
const SITES_PER_QUERY = 11;
/** Enough same-product stores from the stores' own search to skip Google Shopping. */
const MIN_SITE_MATCHES = 2;
const MAX_SHOPPING_QUERIES = 3;
export const REDISCOVER_AFTER_MS = 20 * 60 * 60 * 1000;
export const DEFAULT_URL_CACHE_DELAY_MS = 15_000;

/**
 * Artificial delay when serving a cross-user URL cache hit so discovery feels realistic in the UI.
 * Defaults to 15 s outside Vitest (0 ms under Vitest unless LIVE_URL_CACHE_DELAY_MS is explicitly set).
 */
export function urlCacheDelayMs(): number {
  const raw = process.env.LIVE_URL_CACHE_DELAY_MS?.trim();
  if (raw) {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  return process.env.VITEST ? 0 : DEFAULT_URL_CACHE_DELAY_MS;
}

/** "search" (default): the WP11 product search (DataForSEO + agent-chosen alternatives). "serpapi": WP10 Google Shopping. */
/**
 * Searches in progress in this process. A pipeline run for a newer revision (the user edited the item while
 * it was being searched) waits for the search instead of ranking an empty list.
 */
const inFlight = new Map<string, Promise<unknown>>();

export const discoveryMode = () => (process.env.LIVE_DISCOVERY === "serpapi" ? "serpapi" : "search");

/** Accessories that share the watch's name ("Garmin Venu 3S okosóra szíj"). "szíjjal" (= with strap) is fine. */
const ACCESSORY = /\b(szíj|szij|strap|tok|case|fólia|folia|üvegfólia|protector|védő|vedo|töltő|tolto|charger|kábel|kabel|cable|karkötő|karkoto|adapter|fülharang|fulharang|gumiharang|eartips?)\b/i;

export interface DiscoverSummary {
  /** False when another run holds this mission, or it was searched too recently. */
  claimed: boolean;
  searched: boolean;
  newStores: number;
  exact: number;
  alternatives: number;
  unverified: number;
  serpCalls: number;
  stoppedForDeadline: boolean;
  budgetExceeded: boolean;
}

function captureIdentity(c: typeof schema.captures.$inferSelect): ProductIdentity {
  return { title: c.title, brand: c.brand, model: c.model, gtin: c.gtin, sku: c.details?.sku ?? null, color: c.details?.color ?? null };
}

function relevant(capture: ProductIdentity, title: string, capturePrice: number | null, price: number | null): "same" | "family" | null {
  // An accessory or spare part priced far below the saved product is not the product.
  if (capturePrice && price != null && price < capturePrice * 0.3) return null;
  // Accessory words ("strap", "case") are only a red flag without a comparable price: "AirPods Pro 3 with
  // MagSafe Charging Case" is the product itself, a 4 000 Ft "Venu 3 szíj" is not.
  const comparablePrice = capturePrice != null && price != null && price >= capturePrice * 0.5;
  if (ACCESSORY.test(title) && !ACCESSORY.test(capture.title) && !comparablePrice) return null;
  const listing = { title, brand: capture.brand, model: null, gtin: null };
  if (matchProducts(capture, listing)) return "same";
  if (sameFamily(capture, listing)) return "family";
  return null;
}

async function buildQuery(c: typeof schema.captures.$inferSelect): Promise<string> {
  const input = { title: c.title, brand: c.brand, model: c.model, category: c.details?.category ?? null };
  const brand = c.brand?.toLowerCase();
  const r = await runPrompt(searchQueryPrompt, input, {
    fallback: () => ({ query: deterministicQuery(input) }),
    postCheck: (o) => (brand && !o.query.toLowerCase().includes(brand) ? "query must include the brand" : null),
  });
  return r.output.query;
}

async function pool<T>(items: T[], n: number, work: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await work(items[i++]);
  }));
}

async function reuseCachedUrlDiscovery(
  mission: typeof schema.missions.$inferSelect,
  capture: typeof schema.captures.$inferSelect,
  deadlineMs: number,
): Promise<{ exact: number; alternatives: number; newStores: number } | null> {
  const db = await getDb();
  // If this mission already has non-original offers (e.g. "Search again" / daily rediscover), fetch fresh data.
  const own = await db
    .select({ id: schema.trackedOffers.id })
    .from(schema.trackedOffers)
    .where(and(eq(schema.trackedOffers.missionId, mission.id), ne(schema.trackedOffers.role, "original")))
    .limit(1);
  if (own.length > 0) return null;

  const priorMissions = await db
    .select({ id: schema.missions.id, searchedAt: schema.missions.liveSearchedAt })
    .from(schema.missions)
    .innerJoin(schema.captures, eq(schema.missions.captureId, schema.captures.id))
    .where(
      and(
        ne(schema.missions.id, mission.id),
        isNotNull(schema.missions.liveSearchedAt),
        or(eq(schema.captures.canonicalUrl, capture.canonicalUrl), eq(schema.captures.url, capture.url)),
      ),
    )
    .orderBy(desc(schema.missions.liveSearchedAt))
    .limit(10);
  if (!priorMissions.length) return null;

  const cfg = mission.trackConfig ?? {};
  const priorRows = await db
    .select({
      missionId: schema.trackedOffers.missionId,
      offerId: schema.trackedOffers.offerId,
      role: schema.trackedOffers.role,
      matchConfidence: schema.trackedOffers.matchConfidence,
      offerUrl: schema.offers.url,
      offerCanonicalUrl: schema.offers.canonicalUrl,
    })
    .from(schema.trackedOffers)
    .innerJoin(schema.offers, eq(schema.trackedOffers.offerId, schema.offers.id))
    .where(and(inArray(schema.trackedOffers.missionId, priorMissions.map((m) => m.id)), ne(schema.trackedOffers.role, "original")));

  const rowsByMission = new Map<string, typeof priorRows>();
  for (const r of priorRows) {
    if (r.role !== "exact" && r.role !== "alternative") continue;
    if (r.role === "alternative" && cfg.alternatives === false) continue;
    if (r.offerCanonicalUrl === capture.canonicalUrl || r.offerUrl === capture.url) continue;
    if (cfg.stores && !cfg.stores.includes(supportedStore(r.offerUrl)?.host ?? "")) continue;
    const list = rowsByMission.get(r.missionId) ?? [];
    list.push(r);
    rowsByMission.set(r.missionId, list);
  }

  let chosen: typeof priorRows | undefined;
  let sourceMissionId: string | undefined;
  for (const pm of priorMissions) {
    const candidates = rowsByMission.get(pm.id);
    if (candidates && candidates.length > 0) {
      chosen = candidates;
      sourceMissionId = pm.id;
      break;
    }
  }
  if (!chosen || !chosen.length) return null;

  const actualDelay = Math.max(0, Math.min(urlCacheDelayMs(), deadlineMs - Date.now() - 2_000));
  if (actualDelay > 0) await new Promise((resolve) => setTimeout(resolve, actualDelay));

  let exact = 0;
  let alternatives = 0;
  let newStores = 0;
  for (const r of chosen) {
    const role = r.role === "exact" ? "exact" : "alternative";
    if ((await trackOffer(mission.id, r.offerId, role, role === "exact" ? r.matchConfidence : null)) === "created") newStores++;
    if (role === "exact") exact++;
    else alternatives++;
  }
  await saveSearchOutcome(mission.id, {
    status: "found",
    sameStores: exact,
    alternatives,
    pagesChecked: chosen.length,
    problems: [],
  });
  logEvent("live.discover.url_cache_hit", { missionId: mission.id, sourceMissionId, exact, alternatives, delayMs: actualDelay });
  return { exact, alternatives, newStores };
}

/**
 * Find the saved product at other Hungarian stores and track what was verified.
 * Stops before `deadlineMs` (epoch ms) and when the SerpApi budget runs out.
 */
export async function discover(missionId: string, opts: { deadlineMs: number; minAgeMs?: number }): Promise<DiscoverSummary> {
  const sum: DiscoverSummary = { claimed: false, searched: false, newStores: 0, exact: 0, alternatives: 0, unverified: 0, serpCalls: 0, stoppedForDeadline: false, budgetExceeded: false };
  const db = await getDb();
  const [mission] = await db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
  if (!mission || mission.state === "paused" || mission.state === "done") return sum;
  // Claim the mission atomically: overlapping runs (cron + Recheck now + capture) search it once.
  const cutoffMs = Date.now() - (opts.minAgeMs ?? 2 * 60 * 1000);
  const cutoff = cutoffMs > 0 ? new Date(cutoffMs).toISOString() : ""; // "" = only never-searched missions
  const claimed = await db
    .update(schema.missions)
    .set({ liveSearchedAt: nowIso() })
    .where(and(eq(schema.missions.id, missionId), or(isNull(schema.missions.liveSearchedAt), lt(schema.missions.liveSearchedAt, cutoff))))
    .returning({ id: schema.missions.id });
  if (!claimed.length) return sum;
  sum.claimed = true;
  const [capture] = await db.select().from(schema.captures).where(eq(schema.captures.id, mission.captureId)).limit(1);
  if (!capture) return sum;

  const cacheRun = reuseCachedUrlDiscovery(mission, capture, opts.deadlineMs);
  inFlight.set(missionId, cacheRun);
  let cachedHit: { exact: number; alternatives: number; newStores: number } | null = null;
  try {
    cachedHit = await cacheRun;
  } finally {
    inFlight.delete(missionId);
  }
  if (cachedHit) {
    Object.assign(sum, { searched: true, ...cachedHit });
    logEvent("live.discover", { missionId, mode: "url_cache", ...sum });
    return sum;
  }

  if (discoveryMode() === "search") {
    const run = discoverWithSearch(mission, capture, opts.deadlineMs);
    inFlight.set(missionId, run);
    try {
      const r = await run;
      Object.assign(sum, { searched: true, exact: r.exact, alternatives: r.alternatives, newStores: r.newStores });
    } catch (e) {
      // Tell the item page the search failed (and why) instead of quietly showing nothing.
      const budget = e instanceof DataForSeoBudgetExceeded;
      await saveSearchOutcome(missionId, { status: "failed", sameStores: 0, alternatives: 0, pagesChecked: 0, problems: [budget ? "budget" : "search_errors"], detail: (e as Error).message.slice(0, 160) }).catch(() => undefined);
      if (budget) sum.budgetExceeded = true;
      else throw e;
    } finally {
      inFlight.delete(missionId);
      logEvent("live.discover", { missionId, mode: "search", ...sum });
    }
    return sum;
  }
  const me = captureIdentity(capture);
  const captureHost = hostOf(capture.canonicalUrl);
  // Settings from "Start tracking" on /test: which supported stores, and whether to keep alternatives.
  const cfg = mission.trackConfig ?? {};
  const storeAllowed = (url: string) => shouldFetchStore(url) && (!cfg.stores || cfg.stores.includes(supportedStore(url)?.host ?? ""));
  const timeLeft = () => opts.deadlineMs - Date.now();

  const listings: (StoreListing & { kind: "same" | "family"; fromSiteSearch?: boolean })[] = [];
  const skipped: StoreListing[] = [];
  const seenHosts = new Set([captureHost]);
  const sameCount = () => listings.filter((l) => l.kind === "same").length;

  // 1. Product cards. Google Shopping HU is erratic for some queries (it sometimes answers a model name
  // with generic fitness trackers), so try the most specific queries first until enough cards are relevant:
  // GTIN → manufacturer part number → "brand model okosóra" → the title's first words.
  const cards: ShoppingCard[] = [];
  const seenCards = new Set<string>();
  // Each store lookup costs a SerpApi call: only multi-store cards are worth one, or a single-store card
  // from a supported store; price-comparison sites' cards (Árukereső, Árgép) never are.
  const worth = (c: ShoppingCard) => !/árukereső|arukereso|árgép|argep/i.test(c.store) && (c.multipleSources || !!supportedStoreByName(c.store));
  const addCards = (list: ShoppingCard[]) => {
    for (const c of list) {
      const key = c.productId ?? c.title;
      if (seenCards.has(key) || !worth(c) || !relevant(me, c.title, capture.price, c.serpPrice)) continue;
      seenCards.add(key);
      cards.push(c);
    }
  };
  try {
    // 0. Search the supported stores themselves by name (Google web search, site: filter).
    const allowedHosts = (cfg.stores ?? SUPPORTED_STORES.map((st) => st.host)).filter((h) => h !== captureHost && !captureHost.endsWith(`.${h}`));
    const name = await buildQuery(capture);
    for (let k = 0; k < allowedHosts.length; k += SITES_PER_QUERY) {
      const results = await searchStoreSites(name, allowedHosts.slice(k, k + SITES_PER_QUERY));
      sum.serpCalls++;
      for (const r of results) {
        const host = hostOf(r.url);
        const store = supportedStore(r.url);
        if (!store || seenHosts.has(host) || !storeAllowed(r.url)) continue;
        const kind = relevant(me, r.title, capture.price, null);
        if (!kind) continue;
        seenHosts.add(host);
        listings.push({ store: store.name, url: r.url, title: r.title, serpPrice: null, kind, fromSiteSearch: true });
      }
    }
    sum.searched = true;

    const queries: (() => Promise<string | null>)[] = [
      async () => (normalizeGtin(capture.gtin) ? capture.gtin!.replace(/\D/g, "") : null),
      async () => productKey(me).partNumbers.find((p) => /^\d{3}-\d{5}-\d{2}$/.test(p) || p.length >= 8) ?? null,
      () => buildQuery(capture),
      async () => capture.title.split(/\s+/).slice(0, 5).join(" "),
    ];
    const tried = new Set<string>();
    // Google Shopping only when the stores' own search found too little.
    for (const next of queries) {
      if (sameCount() >= MIN_SITE_MATCHES || cards.length >= MIN_RELEVANT_CARDS || tried.size >= MAX_SHOPPING_QUERIES) break;
      const q = (await next())?.trim();
      if (!q || tried.has(q.toLowerCase())) continue;
      tried.add(q.toLowerCase());
      addCards(await searchShopping(q));
      sum.serpCalls++;
    }
    sum.searched = true;
    // Same product first, then multi-store cards, then the rest of the family.
    // Multi-store cards first (one lookup, many stores), then the same product before related models.
    const score = (c: ShoppingCard) => (c.multipleSources ? 0 : 2) + (relevant(me, c.title, capture.price, c.serpPrice) === "same" ? 0 : 1);
    cards.sort((a, b) => score(a) - score(b) || a.position - b.position);

    // 2. Store links for the best cards.
    for (const card of cards.filter((c) => c.pageToken).slice(0, MAX_CARDS)) {
      if (timeLeft() < 15_000) {
        sum.stoppedForDeadline = true;
        break;
      }
      const stores = await productStores(card.pageToken!);
      sum.serpCalls++;
      for (const st of stores) {
        const host = hostOf(st.url);
        if (seenHosts.has(host) || isNeverFetchHost(host)) continue;
        const kind = relevant(me, st.title || card.title, capture.price, st.serpPrice);
        if (!kind) continue;
        seenHosts.add(host);
        if (!storeAllowed(st.url)) {
          // Not on the supported store list: don't fetch it, show the Google Shopping price as unconfirmed.
          if (kind === "same") skipped.push(st);
          continue;
        }
        listings.push({ ...st, kind });
      }
      if (listings.filter((l) => l.kind === "same").length >= MAX_STORES) break;
    }
    listings.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "same" ? -1 : 1));
    for (const st of skipped) {
      const reason = "not_supported: store isn't on Lurk's supported list";
      await db
        .insert(schema.unverifiedOffers)
        .values({ id: newId("unv"), missionId, store: st.store, title: st.title, url: st.url, serpPrice: st.serpPrice, reason, createdAt: nowIso() })
        .onConflictDoUpdate({ target: [schema.unverifiedOffers.missionId, schema.unverifiedOffers.url], set: { reason, serpPrice: st.serpPrice } });
      sum.unverified++;
    }

    // 3. Verify each store page. Only parsed pages become offers.
    const alternatives: { offerId: string; price: number }[] = [];
    const trackedRows = await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, missionId));
    const existing = new Set(trackedRows.map((r) => r.offerId));
    await pool(listings.slice(0, MAX_STORES), FETCH_CONCURRENCY, async (l) => {
      if (timeLeft() < 12_000) {
        sum.stoppedForDeadline = true;
        return;
      }
      const page = await fetchProductPage(l.url);
      if (!page.ok || page.notModified) {
        // A site-search hit that isn't a product page (a category or blog page) is just noise.
        if (l.fromSiteSearch) return;
        const reason = page.ok ? "not_modified" : `${page.reason}: ${page.detail}`;
        await db
          .insert(schema.unverifiedOffers)
          .values({ id: newId("unv"), missionId, store: l.store, title: l.title, url: l.url, serpPrice: l.serpPrice, reason, createdAt: nowIso() })
          .onConflictDoUpdate({ target: [schema.unverifiedOffers.missionId, schema.unverifiedOffers.url], set: { reason, serpPrice: l.serpPrice } });
        sum.unverified++;
        return;
      }
      const p = page.product;
      const reading = readingOf(p);
      if (!reading || !relevant(me, p.title, capture.price, p.price)) return;
      const confidence: MatchConfidence | null = matchProducts(me, p);
      const offerId = await upsertPageOffer(p, "live");
      await recordObservation(offerId, reading, "live");
      // A verified page replaces any earlier unverified entry for that store.
      await db.delete(schema.unverifiedOffers).where(and(eq(schema.unverifiedOffers.missionId, missionId), eq(schema.unverifiedOffers.url, l.url)));
      if (confidence) {
        if ((await trackOffer(missionId, offerId, "exact", confidence)) === "created" && !existing.has(offerId)) sum.newStores++;
        sum.exact++;
      } else if (cfg.alternatives !== false && sameFamily(me, p)) {
        alternatives.push({ offerId, price: reading.price });
      }
    });
    // Re-check every tracked "same product" against the current identity rules, from the stored page
    // fields (a store may not be listed again on this run): e.g. a leather-band edition is demoted.
    const exactRows = trackedRows.filter((t) => t.role === "exact" && t.matchConfidence !== "user_confirmed");
    if (exactRows.length) {
      const rows = await db.select().from(schema.offers).where(inArray(schema.offers.id, exactRows.map((t) => t.offerId)));
      for (const o of rows) {
        const sku = (o.variant as { sku?: string | null } | null)?.sku ?? null;
        if (!matchProducts(me, { title: o.title, brand: o.brand, model: o.model, gtin: o.gtin, sku })) await trackOffer(missionId, o.id, "alternative", null);
      }
    }
    // At most 3 alternatives per mission (closest price to what was saved first).
    const tracked = await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, missionId));
    const room = Math.max(0, MAX_ALTERNATIVES - tracked.filter((t) => t.role === "alternative").length);
    const target = capture.price ?? 0;
    const fresh = alternatives.filter((a) => !tracked.some((t) => t.offerId === a.offerId));
    fresh.sort((a, b) => Math.abs(a.price - target) - Math.abs(b.price - target));
    for (const a of fresh.slice(0, room)) {
      if ((await trackOffer(missionId, a.offerId, "alternative", null)) === "created") sum.newStores++;
    }
    sum.alternatives = (await db.select().from(schema.trackedOffers).where(and(eq(schema.trackedOffers.missionId, missionId), eq(schema.trackedOffers.role, "alternative")))).length;
  } catch (e) {
    if (e instanceof SerpBudgetExceeded) sum.budgetExceeded = true;
    else throw e;
  } finally {
    logEvent("live.discover", { missionId, ...sum });
  }
  return sum;
}

/** Offers tracked for a mission (not its own original page), with how sure we are they're the same product. */
export async function trackedCandidates(missionId: string): Promise<OfferWithLatestObservation[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.trackedOffers)
    .where(and(eq(schema.trackedOffers.missionId, missionId), ne(schema.trackedOffers.role, "original")));
  const offers = new Map((await loadOffers(rows.map((r) => r.offerId))).map((o) => [o.id, o]));
  return rows.flatMap((r) => {
    const o = offers.get(r.offerId);
    return o ? [{ ...o, matchConfidence: r.role === "exact" ? r.matchConfidence : null }] : [];
  });
}

export class LiveProvider implements OfferProvider {
  name = "live";

  async search(q: OfferQuery): Promise<OfferWithLatestObservation[]> {
    if (!q.missionId) return [];
    const db = await getDb();
    const [m] = await db.select({ at: schema.missions.liveSearchedAt }).from(schema.missions).where(eq(schema.missions.id, q.missionId)).limit(1);
    // Search right after a product is saved; later refreshes come from rediscover / Recheck now.
    // The product search (DataForSEO, every page read) takes 1–3 minutes; Shopping discovery ~30 s.
    const budgetMs = discoveryMode() === "search" ? 220_000 : 90_000;
    if (m && !m.at) await discover(q.missionId, { deadlineMs: Date.now() + budgetMs, minAgeMs: Number.MAX_SAFE_INTEGER });
    else await inFlight.get(q.missionId)?.catch(() => undefined);
    return trackedCandidates(q.missionId);
  }

  async getOffer(id: string): Promise<OfferWithLatestObservation | null> {
    return (await loadOffers([id]))[0] ?? null;
  }
}

export const liveProvider = new LiveProvider();
