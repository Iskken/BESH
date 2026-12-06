import { canonicalizeUrl } from "@lurk/shared";
import { logEvent } from "../log";
import { fetchProductPage, isNeverFetchHost } from "../live/fetch";
import type { ExtractedProduct } from "@lurk/shared";
import { matchProducts, productKey, sameFamily, type ProductIdentity } from "../live/identity";
import { hostOf } from "../live/store";
import { findCandidates } from "./finder";
import { isExcluded, looksLike } from "./queries";
import { SearchSpec, tierRank, type Candidate, type RequirementCheck, type SearchResult, type SearchRun, type SearchSpecInput, type Tier } from "./spec";

/**
 * searchProducts(spec) (WP11): the product search used by the background process and by the agent's
 * `search_products` tool. A finder runs the caller's Google queries and proposes candidate pages; code reads each page
 * for price/stock/shipping, decides closeness with the identity rules, applies the spec's rules and ranks.
 * Prices only ever come from the store pages.
 */

const CONCURRENCY = 4;
const TIER_LABEL: Record<Tier, string> = { exact: "same product", variant: "other variant", generation: "related model / other generation", brand: "other model of the same brand", category: "other brand" };
/** Search, magazine and news paths: not a product page when we couldn't read a price there. */
const NON_PRODUCT = /\/(kereses|kereso|search|magazin|cikk|blog|hirek|news|teszt|review)\b|[?&](q|search|keyword)=/i;
const FETCH_RESERVE_MS = 12_000;

type Drop = "dead_link" | "not_a_product_page" | "uncited" | "comparison_site" | "anchor_page" | "same_model" | "accessory" | "other_product_type" | "duplicate" | "out_of_scope" | "brand" | "colour" | "price" | "stock" | "requirement" | "deadline";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Accept a candidate only if it came from the search results (its page or its site). */
function isCited(url: string, cited: string[]): boolean {
  if (!cited.length) return true; // no citation data in this response format: verification still applies
  const host = hostOf(url);
  return cited.some((c) => c === url || hostOf(c) === host || fold(c).replace(/^www\./, "") === host);
}

function brandOf(i: ProductIdentity): string | null {
  return productKey(i).brand;
}

/** Closeness from the identity rules; code may only move a result further away than the finder said, unless it proves "exact". */
export function settleTier(anchor: ProductIdentity, page: ProductIdentity, claimed: Tier): { tier: Tier; reasons: string[] } {
  const reasons: string[] = [];
  const m = matchProducts(anchor, page);
  if (m) {
    reasons.push(m === "gtin" ? "Same barcode (GTIN)" : "Same model and variant");
    return { tier: "exact", reasons };
  }
  const ab = brandOf(anchor);
  const pb = brandOf(page);
  if (ab && pb && ab !== pb) {
    reasons.push(`Different brand (${page.brand ?? pb})`);
    return { tier: "category", reasons };
  }
  let tier: Tier = claimed === "exact" ? "variant" : claimed;
  const ka = productKey(anchor);
  const kp = productKey(page);
  if (sameFamily(anchor, page) && ka.family === kp.family) {
    if (tierRank(tier) < tierRank("variant")) tier = "variant";
    if (ka.colors.length && kp.colors.length && ka.colors.join() !== kp.colors.join()) reasons.push("Different colour");
    if (ka.sizeMm && kp.sizeMm && ka.sizeMm !== kp.sizeMm) reasons.push(`Different size (${kp.sizeMm} mm)`);
    if (ka.storage && kp.storage && ka.storage !== kp.storage) reasons.push(`Different storage (${kp.storage.toUpperCase()})`);
  } else if (sameFamily(anchor, page)) {
    if (tierRank(tier) < tierRank("generation")) tier = "generation";
    reasons.push("Related model / other generation");
  } else if (tierRank(tier) < tierRank("brand")) {
    tier = "brand";
  }
  return { tier, reasons };
}

/** A finder's reading where it gave one; otherwise "yes" when the product title states the requirement, else "unknown". */
const checks = (list: { requirement: string; value: RequirementCheck }[], wanted: string[], title: string): Record<string, RequirementCheck> =>
  Object.fromEntries(wanted.map((w) => [w, list.find((c) => fold(c.requirement) === fold(w))?.value ?? (fold(title).includes(fold(w)) ? "yes" : "unknown")]));

/** One-sentence reason from the search model, with anything that looks like a price removed. */
const cleanReason = (r: string) => r.replace(/\d[\d\s.,]*\s?(ft|huf|forint|€|eur)\b/gi, "").replace(/\s+/g, " ").trim().slice(0, 240);

export interface SearchOptions {
  deadlineMs?: number;
  /** Called for every result whose store page was read, with the full page data (to save it as an offer). */
  onPage?: (result: SearchResult, page: ExtractedProduct) => void;
}

export async function searchProducts(input: SearchSpecInput, opts: SearchOptions = {}): Promise<SearchRun> {
  const started = Date.now();
  const deadline = opts.deadlineMs ?? started + 75_000;
  const spec = SearchSpec.parse(input);
  const anchor: ProductIdentity = { title: spec.anchor.title, brand: spec.anchor.brand ?? null, model: spec.anchor.model ?? null, gtin: spec.anchor.gtin ?? null };
  const dropped: Partial<Record<Drop, number>> = {};
  const droppedItems: { url: string; title: string; why: string }[] = [];
  const drop = (why: Drop, c?: { url: string; title: string }, detail?: string) => {
    dropped[why] = (dropped[why] ?? 0) + 1;
    if (c) droppedItems.push({ url: c.url, title: c.title, why: detail ? `${why.replace(/_/g, " ")}: ${detail}` : why.replace(/_/g, " ") });
  };

  const found = await findCandidates(spec);
  const anchorUrl = spec.anchor.url ? canonicalizeUrl(spec.anchor.url) : null;
  const seen = new Set<string>();
  const queue: Candidate[] = [];
  for (const c of found.candidates) {
    let url: string;
    try {
      url = canonicalizeUrl(c.url);
    } catch {
      drop("uncited");
      continue;
    }
    // Candidates the finder itself placed outside the scope are still checked: they may be shown as close matches.
    if (!/^https?:\/\//.test(url)) drop("uncited", c);
    else if (isNeverFetchHost(hostOf(url))) drop("comparison_site", c);
    else if (url === anchorUrl) drop("anchor_page", c);
    else if (seen.has(url)) drop("duplicate", c);
    else if (!isCited(c.url, found.cited)) drop("uncited", c);
    else {
      seen.add(url);
      queue.push({ ...c, url });
    }
  }

  const results: SearchResult[] = [];
  const pages = new Map<string, ExtractedProduct>();
  const seenFinal = new Set<string>();
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      while (i < queue.length) {
        const c = queue[i++];
        if (deadline - Date.now() < FETCH_RESERVE_MS) {
          drop("deadline", c);
          continue;
        }
        const page = await fetchProductPage(c.url);
        const ok = page.ok && !page.notModified;
        // Raw search results and name-only matches (often category, review or news pages) count only as readable product pages.
        if (!ok && (c.origin === "search" || c.origin === "name_match")) {
          drop("not_a_product_page", c, page.ok ? "not modified" : page.reason);
          continue;
        }
        // Where the link really leads (search redirects are resolved by the fetcher).
        const finalUrl = page.finalUrl;
        if (!ok && !page.ok && page.reason === "not_found") {
          drop("dead_link", c, page.ok ? "" : page.detail);
          continue;
        }
        if (!ok && NON_PRODUCT.test(new URL(finalUrl).pathname + new URL(finalUrl).search)) {
          drop("not_a_product_page", c);
          continue;
        }
        if (finalUrl !== c.url && seenFinal.has(finalUrl)) {
          drop("duplicate", c);
          continue;
        }
        seenFinal.add(finalUrl);
        const p = ok ? page.product : null;
        const identity: ProductIdentity = p
          ? { title: p.title, brand: p.brand, model: p.model, gtin: p.gtin, sku: p.sku, size: p.size, color: p.color }
          : { title: c.title, brand: c.brand, model: null, gtin: null };
        const settled = settleTier(anchor, identity, c.tier);
        const must = checks(c.must, spec.must, p?.title ?? c.title);
        const prefer = checks(c.prefer, spec.prefer, p?.title ?? c.title);
        const reasons = [...settled.reasons, cleanReason(c.reason)].filter(Boolean);
        const unknowns = [
          ...(ok ? [] : [`Price not confirmed: the store page couldn't be read (${page.ok ? "not modified" : page.reason.replace(/_/g, " ")})`]),
          ...(p && p.shipping == null ? ["Shipping not stated"] : []),
          ...Object.entries(must).filter(([, v]) => v === "unknown").map(([k]) => `Not confirmed: ${k}`),
        ];

        // Rules, in code.
        const brand = brandOf(identity);
        // Closeness outside the scope doesn't hide a result: it becomes a "close match", listed after the matches.
        const inScope = tierRank(settled.tier) <= tierRank(spec.scope) && !(spec.variant.color === "must" && settled.reasons.includes("Different colour"));
        if (!inScope && tierRank(settled.tier) <= tierRank(spec.scope)) reasons.unshift("Outside your settings: different colour");
        else if (!inScope) reasons.unshift(`Outside your settings: ${TIER_LABEL[settled.tier]}`);
        const item = { url: finalUrl, title: p?.title ?? c.title };
        const pageText = `${item.title} ${p?.details.category ?? ""} ${finalUrl}`;
        // The agent's words for this product: what's a wrong match, and what this kind of product is called.
        if (isExcluded(item.title, spec.anchor.title, spec.excludeWords)) drop("accessory", item);
        else if (tierRank(settled.tier) >= tierRank("brand") && !looksLike(pageText, spec.productWords)) drop("other_product_type", item);
        else if (spec.excludeSameModel && tierRank(settled.tier) <= tierRank("variant")) drop("same_model", item);
        else if (spec.brands.include?.length && !spec.brands.include.some((b) => brand === fold(b))) drop("brand", item);
        else if (spec.brands.exclude?.some((b) => brand === fold(b))) drop("brand", item);
        else if (p?.price != null && spec.price.max != null && p.price > spec.price.max) drop("price", item);
        else if (p?.price != null && spec.price.maxVsAnchor != null && spec.anchor.price && p.price > spec.anchor.price * spec.price.maxVsAnchor) drop("price", item);
        else if (spec.inStockOnly && p?.availability === "out_of_stock") drop("stock", item);
        else if (Object.values(must).includes("no")) drop("requirement", item);
        else {
          if (p) pages.set(finalUrl, p);
          results.push({
            inScope,
            url: finalUrl,
            store: hostOf(finalUrl) || c.store,
            title: p?.title ?? c.title,
            brand: p?.brand ?? c.brand,
            tier: settled.tier,
            price: p?.price ?? null,
            shipping: p?.shipping ?? null,
            inStock: p ? (p.availability === "in_stock" || p.availability === "limited" ? true : p.availability === "out_of_stock" ? false : null) : null,
            imageUrl: p?.imageUrl ?? null,
            verified: ok,
            must,
            prefer,
            reasons,
            unknowns,
          });
        }
      }
    }),
  );

  rank(results, spec);
  const run: SearchRun = {
    results: results.slice(0, spec.limit),
    stats: { searchQueries: found.queries, candidates: found.candidates.length, verified: results.filter((r) => r.verified).length, dropped, droppedItems, ms: Date.now() - started },
  };
  for (const r of run.results) {
    const page = pages.get(r.url);
    if (page) opts.onPage?.(r, page);
  }
  const { droppedItems: _items, ...counts } = run.stats;
  // Why pages were dropped, with the shops behind it (so an empty search can be read from the logs).
  const why: Record<string, string[]> = {};
  for (const d of run.stats.droppedItems) (why[d.why] ??= []).push(hostOf(d.url) ?? d.url);
  const dropDetail = Object.fromEntries(Object.entries(why).map(([k, hosts]) => [k, `${hosts.length}: ${[...new Set(hosts)].slice(0, 6).join(", ")}`]));
  logEvent("search.done", { anchor: spec.anchor.title.slice(0, 80), scope: spec.scope, rankBy: spec.rankBy, ...counts, dropDetail, returned: run.results.length, inScope: run.results.filter((r) => r.inScope).length });
  return run;
}

const yesCount = (r: Record<string, RequirementCheck>) => Object.values(r).filter((v) => v === "yes").length;

/** Ranking in code. Unconfirmed prices always come after confirmed ones for price-based orders. */
export function rank(results: SearchResult[], spec: SearchSpec): void {
  const price = (r: SearchResult) => r.price ?? Number.POSITIVE_INFINITY;
  const colourPenalty = (r: SearchResult) => (spec.variant.color === "prefer" && r.reasons.includes("Different colour") ? 1 : 0);
  const quality = (r: SearchResult) => 1 + yesCount(r.prefer) * 0.5 + yesCount(r.must) * 0.25 - tierRank(r.tier) * 0.1;
  results.sort((a, b) => {
    // Matches first; close matches (outside the requested closeness) after them.
    if (a.inScope !== b.inScope) return a.inScope ? -1 : 1;
    if (spec.rankBy === "cheapest") return price(a) - price(b) || tierRank(a.tier) - tierRank(b.tier);
    if (spec.rankBy === "best_value") {
      if (a.price == null || b.price == null) return (a.price == null ? 1 : 0) - (b.price == null ? 1 : 0);
      return quality(b) / b.price - quality(a) / a.price;
    }
    return tierRank(a.tier) - tierRank(b.tier) || colourPenalty(a) - colourPenalty(b) || yesCount(b.prefer) - yesCount(a.prefer) || price(a) - price(b);
  });
}
