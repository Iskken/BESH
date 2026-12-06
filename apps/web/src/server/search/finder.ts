import { logEvent } from "../log";
import { isNeverFetchHost } from "../live/fetch";
import { hostOf } from "../live/store";
import { searchWeb, type SiteResult } from "../live/serpapi";
import { dataForSeoSearchWeb } from "../live/dataforseo";
import { antigravityFind } from "./antigravity";
import { codexFind } from "./codex";
import { buildQueries, relevance } from "./queries";
import { TIERS, type Candidate, type FindResult, type SearchSpec } from "./spec";

/**
 * Candidate finders (WP11). Default: run Google web searches for Hungary (DataForSEO; "serpapi" for
 * SerpApi) with the caller's queries, or with queries built from the saved product (queries.ts), rank the
 * results by relevance and hand the best pages to the engine, which reads each one and decides in code
 * what it is. No model is involved: the agent chooses the queries.
 * "codex" / "antigravity": a local agent CLI searches the web on its own (see codex.ts, antigravity.ts).
 */
export async function findCandidates(spec: SearchSpec): Promise<FindResult> {
  if (process.env.SEARCH_FINDER === "codex") return codexFind(spec, rules(spec));
  if (process.env.SEARCH_FINDER === "antigravity") return antigravityFind(spec, rules(spec));
  return searchFind(spec, process.env.SEARCH_FINDER === "serpapi" ? searchWeb : withSerpFallback);
}

/** DataForSEO, and SerpApi for a query DataForSEO couldn't answer (its Google errors come in bursts). */
async function withSerpFallback(q: string): Promise<SiteResult[]> {
  try {
    return await dataForSeoSearchWeb(q);
  } catch (e) {
    if (!process.env.SERPAPI_API_KEY) throw e;
    logEvent("search.serpapi_fallback", { error: (e as Error).message.slice(0, 120) });
    return searchWeb(q);
  }
}

/** Pages the engine reads per search, at most. */
const MAX_CANDIDATES = 30;
const NOT_A_STORE = /(^|\.)(facebook\.com|youtube\.com|wikipedia\.org|reddit\.com|instagram\.com|tiktok\.com)$/;
/**
 * Shops that refuse our bot (checked 6 Dec 2026: eMAG answers robots.txt with HTTP 511, Alza and Allegro with 403).
 * We don't work around that, so their links would only use up the page budget.
 */
const BLOCKS_BOTS = /(^|\.)(emag\.hu|alza\.hu|allegro\.hu)$/;

/**
 * A Hungarian shop: a .hu site, or a site's Hungarian section (/hu/…). Foreign shops (Trendyol, idealo, eBay,
 * Slovak and Czech stores Google mixes in) refuse bots or price in other currencies, so they never become offers.
 */
export function isHungarianShop(url: string): boolean {
  try {
    const u = new URL(url);
    return /\.hu$/.test(u.hostname) || /^\/hu([-_/]|$)/i.test(u.pathname);
  } catch {
    return false;
  }
}

let STAGGER_MS = 1000;
/** Tests only. */
export function setQueryStagger(ms: number): void {
  STAGGER_MS = ms;
}

/** Scores below this are search noise (no query word in the title or link, or an accessory). */
const MIN_RELEVANCE = 0.25;

export async function searchFind(spec: SearchSpec, web: (q: string) => Promise<SiteResult[]>): Promise<FindResult> {
  const queries = buildQueries(spec);
  // One failed query doesn't sink the search; all of them failing does.
  // Started a second apart: simultaneous calls fail more often on DataForSEO's side.
  const settled = await Promise.allSettled(queries.map((q, i) => new Promise((r) => setTimeout(r, i * STAGGER_MS)).then(() => web(q))));
  const failed = settled.flatMap((x) => (x.status === "rejected" ? [(x.reason as Error).message] : []));
  if (failed.length === settled.length) throw new Error(failed[0]);
  if (failed.length) logEvent("search.web_query_failed", { failed: failed.length, of: settled.length, error: failed[0].slice(0, 160) });

  const skipped: Record<string, number> = {};
  const skip = (why: string) => (skipped[why] = (skipped[why] ?? 0) + 1);
  const best = new Map<string, { r: SiteResult; score: number; query: number }>();
  settled.forEach((x, qi) => {
    for (const r of x.status === "fulfilled" ? x.value : []) {
      const host = hostOf(r.url);
      if (!host || isNeverFetchHost(host)) skip("comparison_site");
      else if (NOT_A_STORE.test(host)) skip("not_a_store");
      else if (BLOCKS_BOTS.test(host)) skip("blocks_bots");
      else if (!isHungarianShop(r.url)) skip("foreign_site");
      else {
        const score = relevance(r, queries[qi], spec);
        if (score < MIN_RELEVANCE) skip("irrelevant");
        else if ((best.get(r.url)?.score ?? -Infinity) < score) best.set(r.url, { r, score, query: qi });
        else skip("duplicate");
      }
    }
  });
  // Most relevant first; the page budget goes to them.
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const candidates: Candidate[] = ranked.slice(0, MAX_CANDIDATES).map(({ r }) => ({
    url: r.url,
    store: hostOf(r.url),
    title: r.title,
    brand: null,
    // The closest tier is only a starting claim: the engine moves it as far as the page shows.
    tier: "exact",
    must: [],
    prefer: [],
    reason: "",
    origin: "search",
  }));
  if (ranked.length > MAX_CANDIDATES) skipped.over_page_budget = ranked.length - MAX_CANDIDATES;
  logEvent("search.find", {
    queries: queries.map((q, i) => ({ q: q.slice(0, 120), results: settled[i].status === "fulfilled" ? (settled[i] as PromiseFulfilledResult<SiteResult[]>).value.length : "failed" })),
    candidates: candidates.length,
    skipped,
  });
  return { candidates, queries, cited: candidates.map((c) => c.url) };
}

const TIER_HELP: Record<string, string> = {
  exact: "the same model AND the same variant (colour, size, storage, edition)",
  variant: "the same model in any variant",
  generation: "the same product line, a nearby older or newer generation",
  brand: "other models of the same brand and category",
  category: "any brand, same category, meeting the requirements",
};

/** The spec's rules in words, for the agent-CLI finders. */
export const rules = (spec: SearchSpec) => {
  const allowed = TIERS.slice(0, TIERS.indexOf(spec.scope) + 1);
  return [
    `Allowed closeness (tier), from closest: ${allowed.map((t) => `"${t}" = ${TIER_HELP[t]}`).join("; ")}.`,
    spec.scope !== "exact" ? `Colour: ${spec.variant.color === "must" ? "must match" : spec.variant.color === "prefer" ? "prefer the same, others allowed" : "any"}.` : "",
    ["generation", "brand", "category"].includes(spec.scope) ? `Generations: up to ${spec.generation.older} older${spec.generation.newer ? ", newer allowed" : ", no newer ones"}.` : "",
    spec.excludeSameModel ? "The shopper wants alternatives: do NOT return the saved product's own model in any variant." : "",
    spec.brands.include?.length ? `Only these brands: ${spec.brands.include.join(", ")}.` : "",
    spec.brands.exclude?.length ? `Exclude brands: ${spec.brands.exclude.join(", ")}.` : "",
    spec.must.length ? `Requirements: ${spec.must.join("; ")}.` : "",
    spec.prefer.length ? `Nice to have: ${spec.prefer.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
};
