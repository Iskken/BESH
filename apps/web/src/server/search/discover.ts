import { and, eq, inArray } from "drizzle-orm";
import { loadAgentProfile, profileLines } from "../agent/profile";
import type { ExtractedProduct, Intent } from "@lurk/shared";
import { getDb, schema } from "../db";
import { logEvent } from "../log";
import { nowIso } from "../ids";
import { runPrompt } from "../llm/run";
import { fakeSearchPlan, searchPlanPrompt, type SearchPlanInput, type SearchPlanOutput } from "../llm/prompts/agent-search-plan";
import { matchProducts, productKey, type ProductIdentity } from "../live/identity";
import { hostOf, readingOf, recordObservation, trackOffer, upsertPageOffer } from "../live/store";
import { supportedStore } from "../live/stores";
import { searchProducts } from "./engine";
import type { SearchResult, SearchSpecInput } from "./spec";

/**
 * Discovery with the product search (WP11), run when a product is saved and by the daily job. The agent plans
 * the search (agent-search-plan) from the product, the user's comment and their learned preferences: queries for
 * the same product at other stores, queries for alternatives, and the words that mark wrong matches. Our search
 * runs both sets in parallel; without a plan (the agent failed) it falls back to the product's identifiers and name.
 * Every store page that was read becomes an offer with its price and is tracked on the mission as the same
 * product (identity rules) or as an alternative; the pipeline ranks them from there.
 */

/** Alternatives tracked per mission, at most. */
const MAX_ALTERNATIVES = 6;

type Mission = typeof schema.missions.$inferSelect;
type Capture = typeof schema.captures.$inferSelect;

/** What a search found, kept per item so the page can say so (settings table, key `search_outcome:<missionId>`). */
export interface SearchOutcome {
  status: "found" | "nothing" | "failed";
  at: string;
  /** Other stores selling the same product, and alternatives, tracked after this search. */
  sameStores: number;
  alternatives: number;
  /** Store pages opened. */
  pagesChecked: number;
  /** Why the search was limited: "ai_unavailable" (no agent plan), "search_errors", "budget". */
  problems: string[];
  /** Short technical detail for a failed search. */
  detail?: string;
}

const outcomeKey = (missionId: string) => `search_outcome:${missionId}`;

export async function saveSearchOutcome(missionId: string, o: Omit<SearchOutcome, "at">): Promise<void> {
  const db = await getDb();
  const value = JSON.stringify({ ...o, at: nowIso() });
  await db.insert(schema.settings).values({ key: outcomeKey(missionId), value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

export async function loadSearchOutcomes(missionIds: string[]): Promise<Map<string, SearchOutcome>> {
  if (!missionIds.length) return new Map();
  const db = await getDb();
  const rows = await db.select().from(schema.settings).where(inArray(schema.settings.key, missionIds.map(outcomeKey)));
  const out = new Map<string, SearchOutcome>();
  for (const r of rows) {
    try {
      out.set(r.key.slice("search_outcome:".length), JSON.parse(r.value) as SearchOutcome);
    } catch {
      // a broken row is just "unknown"
    }
  }
  return out;
}

export interface SearchDiscovery {
  exact: number;
  alternatives: number;
  newStores: number;
  plan: SearchPlanOutput | null;
  failed: string[];
}

export function captureIdentity(c: Capture): ProductIdentity {
  return { title: c.title, brand: c.brand, model: c.model, gtin: c.gtin, sku: c.details?.sku ?? null, color: c.details?.color ?? null };
}

/** The agent's plan for this item's search (its product, the user's comment, intent and learned preferences). */
export async function planSearch(mission: Mission, capture: Capture): Promise<SearchPlanOutput & { fromAgent: boolean }> {
  const intent = mission.intent as Intent | null;
  return planForProduct({
    product: {
      title: capture.title,
      brand: capture.brand,
      model: capture.model,
      partNumbers: productKey(captureIdentity(capture)).partNumbers,
      gtin: capture.gtin,
      category: capture.details?.category ?? null,
      store: hostOf(capture.canonicalUrl),
    },
    comment: capture.rawComment,
    goal: intent?.goal ?? null,
    requirements: (intent?.requirements ?? []).map((r) => `${r.key}: ${r.value}${r.hard ? " (must)" : ""}`),
    userId: mission.userId,
    alternatives: mission.trackConfig?.alternatives !== false,
  });
}

/** The agent's search plan for any product (the /test page and the agent's tool use it without a saved item). */
export async function planForProduct(i: Omit<SearchPlanInput, "preferences"> & { userId: string }): Promise<SearchPlanOutput & { fromAgent: boolean }> {
  const db = await getDb();
  const prefs = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, i.userId));
  const { userId, ...rest } = i;
  // Learned preferences and the agent's own profile of the user (brands they like or avoid, price sensitivity, …).
  const profile = profileLines(await loadAgentProfile(i.userId));
  const input: SearchPlanInput = { ...rest, preferences: [...prefs.map((p) => `${p.direction} ${p.key}=${p.value} (${p.strength.toFixed(2)})`), ...profile] };
  const r = await runPrompt(searchPlanPrompt, input, {
    fallback: () => fakeSearchPlan(input),
    postCheck: (o) =>
      [...o.sameProductQueries, ...o.alternativeQueries].some((q) => /https?:|www\.|site:|\d[\d\s.,]*\s?(ft|huf|eur|€)/i.test(q)) ? "queries may not contain URLs, site: or prices" : null,
  });
  if (r.fallbackUsed) logEvent("search.plan_fallback", { userId, product: i.product.title.slice(0, 60) });
  return { ...r.output, fromAgent: !r.fallbackUsed };
}

export async function discoverWithSearch(mission: Mission, capture: Capture, deadlineMs: number): Promise<SearchDiscovery> {
  const db = await getDb();
  const me = captureIdentity(capture);
  const cfg = mission.trackConfig ?? {};
  const anchor: SearchSpecInput["anchor"] = {
    title: capture.title,
    brand: capture.brand,
    model: capture.model,
    gtin: capture.gtin,
    price: capture.price,
    url: capture.url,
    category: capture.details?.category ?? null,
  };
  // "Start tracking" settings on /test may limit the stores.
  const storeAllowed = (url: string) => !cfg.stores || cfg.stores.includes(supportedStore(url)?.host ?? "");
  const found: { result: SearchResult; page: ExtractedProduct; from: "same" | "alternatives" }[] = [];
  const collect = (from: "same" | "alternatives") => (result: SearchResult, page: ExtractedProduct) => found.push({ result, page, from });

  const plan = await planSearch(mission, capture);
  const words = { excludeWords: plan.excludeWords, productWords: plan.productWords };
  // No queries from the agent = the fallback queries built from the product's identifiers and name.
  const same = searchProducts(
    { anchor, ...(plan.sameProductQueries.length ? { queries: plan.sameProductQueries } : {}), ...words, scope: "variant", variant: { color: "prefer" }, rankBy: "closest_match", limit: 12 },
    { deadlineMs, onPage: collect("same") },
  );
  const alternatives =
    cfg.alternatives === false || !plan.alternativeQueries.length
      ? Promise.resolve(null)
      : searchProducts(
          { anchor, queries: plan.alternativeQueries, ...words, scope: "category", excludeSameModel: true, must: plan.must, brands: { exclude: plan.avoidBrands }, rankBy: "closest_match", limit: 8 },
          { deadlineMs, onPage: collect("alternatives") },
        );
  const settled = await Promise.allSettled([same, alternatives]);
  const failed = settled.flatMap((s) => (s.status === "rejected" ? [(s.reason as Error).message] : []));
  // Every search that ran failed (an alternatives search that wasn't needed doesn't count as success).
  const ran = settled.filter((s) => !(s.status === "fulfilled" && s.value === null)).length;
  if (failed.length === ran) throw settled[0].status === "rejected" ? settled[0].reason : new Error(failed[0]);
  const pagesChecked = settled.reduce((n, s) => n + (s.status === "fulfilled" && s.value ? s.value.stats.candidates : 0), 0);

  const sum: SearchDiscovery = { exact: 0, alternatives: 0, newStores: 0, plan, failed };
  const tracked = await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, mission.id));
  const existing = new Set(tracked.map((t) => t.offerId));
  const captureHost = hostOf(capture.canonicalUrl);
  const alternativeIds: string[] = [];
  // Same product first, then other variants, then the agent's alternatives (each list in the engine's order).
  for (const { result, page, from } of found.sort((a, b) => (a.from === b.from ? 0 : a.from === "same" ? -1 : 1))) {
    const reading = readingOf(page);
    // Without the agent's plan there are no planned alternatives: related models of the same line (close matches
    // of the same-product search) stand in for them.
    const relatedFallback = !plan.fromAgent && from === "same" && result.tier === "generation";
    if (!reading || (!result.inScope && !relatedFallback) || page.canonicalUrl === capture.canonicalUrl || !storeAllowed(page.canonicalUrl)) continue;
    const confidence = matchProducts(me, page);
    // The store they saved it from: the same product there is their own listing; its other products are
    // alternatives they can buy where they already shop.
    if (confidence && hostOf(page.canonicalUrl) === captureHost) continue;
    const offerId = await upsertPageOffer(page, "live");
    await recordObservation(offerId, reading, "live");
    if (confidence) {
      if ((await trackOffer(mission.id, offerId, "exact", confidence)) === "created" && !existing.has(offerId)) sum.newStores++;
      sum.exact++;
    } else if (!alternativeIds.includes(offerId)) {
      alternativeIds.push(offerId);
    }
  }

  // Re-check tracked "same product" rows against the current identity rules (e.g. another storage size is demoted).
  const exactRows = tracked.filter((t) => t.role === "exact" && t.matchConfidence !== "user_confirmed");
  if (exactRows.length) {
    const rows = await db.select().from(schema.offers).where(inArray(schema.offers.id, exactRows.map((t) => t.offerId)));
    for (const o of rows) {
      const sku = (o.variant as { sku?: string | null } | null)?.sku ?? null;
      if (!matchProducts(me, { title: o.title, brand: o.brand, model: o.model, gtin: o.gtin, sku })) await trackOffer(mission.id, o.id, "alternative", null);
    }
  }
  const now = await db.select().from(schema.trackedOffers).where(and(eq(schema.trackedOffers.missionId, mission.id), eq(schema.trackedOffers.role, "alternative")));
  const room = Math.max(0, MAX_ALTERNATIVES - now.length);
  for (const id of alternativeIds.filter((id) => !now.some((t) => t.offerId === id)).slice(0, room)) {
    if ((await trackOffer(mission.id, id, "alternative", null)) === "created") sum.newStores++;
  }
  sum.alternatives = (await db.select().from(schema.trackedOffers).where(and(eq(schema.trackedOffers.missionId, mission.id), eq(schema.trackedOffers.role, "alternative")))).length;
  const sameStores = (await db.select().from(schema.trackedOffers).where(and(eq(schema.trackedOffers.missionId, mission.id), eq(schema.trackedOffers.role, "exact")))).length;
  await saveSearchOutcome(mission.id, {
    status: sameStores + sum.alternatives > 0 ? "found" : "nothing",
    sameStores,
    alternatives: sum.alternatives,
    pagesChecked,
    problems: [...(plan.fromAgent ? [] : ["ai_unavailable"]), ...(failed.length ? ["search_errors"] : [])],
  });
  logEvent("search.discover", { missionId: mission.id, plan: { same: plan.sameProductQueries, alternatives: plan.alternativeQueries, exclude: plan.excludeWords, productWords: plan.productWords, reason: plan.reason }, found: found.length, exact: sum.exact, alternatives: sum.alternatives, newStores: sum.newStores, failed });
  return sum;
}
