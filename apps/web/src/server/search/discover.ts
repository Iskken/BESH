import { and, eq, inArray } from "drizzle-orm";
import type { ExtractedProduct, Intent } from "@lurk/shared";
import { getDb, schema } from "../db";
import { logEvent } from "../log";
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
export async function planSearch(mission: Mission, capture: Capture): Promise<SearchPlanOutput> {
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
export async function planForProduct(i: Omit<SearchPlanInput, "preferences"> & { userId: string }): Promise<SearchPlanOutput> {
  const db = await getDb();
  const prefs = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, i.userId));
  const { userId, ...rest } = i;
  const input: SearchPlanInput = { ...rest, preferences: prefs.map((p) => `${p.direction} ${p.key}=${p.value} (${p.strength.toFixed(2)})`) };
  const r = await runPrompt(searchPlanPrompt, input, {
    fallback: () => fakeSearchPlan(input),
    postCheck: (o) =>
      [...o.sameProductQueries, ...o.alternativeQueries].some((q) => /https?:|www\.|site:|\d[\d\s.,]*\s?(ft|huf|eur|€)/i.test(q)) ? "queries may not contain URLs, site: or prices" : null,
  });
  if (r.fallbackUsed) logEvent("search.plan_fallback", { userId, product: i.product.title.slice(0, 60) });
  return r.output;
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
  if (failed.length === settled.length) throw settled[0].status === "rejected" ? settled[0].reason : new Error(failed[0]);

  const sum: SearchDiscovery = { exact: 0, alternatives: 0, newStores: 0, plan, failed };
  const tracked = await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, mission.id));
  const existing = new Set(tracked.map((t) => t.offerId));
  const captureHost = hostOf(capture.canonicalUrl);
  const alternativeIds: string[] = [];
  // Same product first, then other variants, then the agent's alternatives (each list in the engine's order).
  for (const { result, page, from } of found.sort((a, b) => (a.from === b.from ? 0 : a.from === "same" ? -1 : 1))) {
    const reading = readingOf(page);
    if (!reading || !result.inScope || hostOf(page.canonicalUrl) === captureHost || !storeAllowed(page.canonicalUrl)) continue;
    const offerId = await upsertPageOffer(page, "live");
    await recordObservation(offerId, reading, "live");
    const confidence = matchProducts(me, page);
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
  logEvent("search.discover", { missionId: mission.id, plan: { same: plan.sameProductQueries, alternatives: plan.alternativeQueries, exclude: plan.excludeWords, productWords: plan.productWords, reason: plan.reason }, found: found.length, exact: sum.exact, alternatives: sum.alternatives, newStores: sum.newStores, failed });
  return sum;
}
