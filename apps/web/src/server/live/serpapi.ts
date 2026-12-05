import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "../db";
import { logEvent } from "../log";
import { nowIso } from "../ids";

/**
 * SerpApi client (architecture §5.1). Google Shopping for Hungary finds product cards; the
 * Immersive Product endpoint lists each card's stores with their own links. Responses are cached
 * for 24 h per query, and calls stop at SERPAPI_MONTHLY_BUDGET.
 * Snippet prices are never presented as verified: they only label unverified candidates.
 */

const ENDPOINT = "https://serpapi.com/search.json";
const CACHE_MS = 24 * 60 * 60 * 1000;
export const HU = { gl: "hu", hl: "hu", google_domain: "google.hu", location: "Hungary" } as const;

export class SerpBudgetExceeded extends Error {
  constructor(used: number, budget: number) {
    super(`SerpApi monthly budget reached (${used}/${budget})`);
  }
}

export interface ShoppingCard {
  position: number;
  title: string;
  store: string;
  productId: string | null;
  pageToken: string | null;
  /** Integer HUF from the listing. Unverified. */
  serpPrice: number | null;
  multipleSources: boolean;
}

export interface StoreListing {
  store: string;
  url: string;
  title: string;
  /** Integer HUF from Google Shopping. Unverified. */
  serpPrice: number | null;
}

type Json = Record<string, unknown>;
const huf = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function mapShoppingResults(json: Json): ShoppingCard[] {
  const rows = Array.isArray(json.shopping_results) ? (json.shopping_results as Json[]) : [];
  return rows
    .map((r, i) => ({
      position: typeof r.position === "number" ? r.position : i + 1,
      title: s(r.title) ?? "",
      store: s(r.source) ?? "",
      productId: s(r.product_id),
      pageToken: s(r.immersive_product_page_token),
      serpPrice: huf(r.extracted_price),
      multipleSources: r.multiple_sources === true,
    }))
    .filter((c) => c.title);
}

export function mapImmersiveStores(json: Json): StoreListing[] {
  const product = (json.product_results ?? {}) as Json;
  const stores = Array.isArray(product.stores) ? (product.stores as Json[]) : [];
  const out: StoreListing[] = [];
  for (const st of stores) {
    const url = s(st.link);
    if (!url || !/^https?:\/\//.test(url)) continue;
    out.push({ store: s(st.name) ?? new URL(url).hostname, url: stripTracking(url), title: s(st.title) ?? s(product.title) ?? "", serpPrice: huf(st.extracted_price) });
  }
  return out;
}

/** Drop Google Shopping click trackers (srsltid, utm_*) from store links. */
export function stripTracking(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (k === "srsltid" || k.startsWith("utm_") || k === "gclid") u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

// ---- transport, cache and budget -------------------------------------------------------------

type Transport = (params: Record<string, string>) => Promise<Json>;

const httpTransport: Transport = async (params) => {
  const key = process.env.SERPAPI_API_KEY;
  if (!key) throw new Error("SERPAPI_API_KEY is not set");
  const res = await fetch(`${ENDPOINT}?${new URLSearchParams({ ...params, api_key: key })}`, { signal: AbortSignal.timeout(30_000) });
  const body = (await res.json().catch(() => ({}))) as Json;
  // "Google hasn't returned any results for this query" is an empty answer, not a failure.
  if (res.ok && typeof body.error === "string" && /hasn't returned any results/i.test(body.error)) return { ...body, error: undefined };
  if (!res.ok || body.error) throw new Error(`SerpApi ${res.status}: ${String(body.error ?? "request failed")}`);
  return body;
};

let transport: Transport = httpTransport;
/** Tests only: replace the network call. */
export function setSerpTransport(t: Transport | null): void {
  transport = t ?? httpTransport;
}

export const monthlyBudget = () => Number(process.env.SERPAPI_MONTHLY_BUDGET ?? 200);
const month = () => nowIso().slice(0, 7);

export async function serpUsage(): Promise<{ used: number; budget: number }> {
  const db = await getDb();
  const [row] = await db.select().from(schema.serpUsage).where(eq(schema.serpUsage.month, month())).limit(1);
  return { used: row?.calls ?? 0, budget: monthlyBudget() };
}

/** Cached SerpApi call. Cache hits are free; a miss counts against the monthly budget first. */
export async function serpCall(params: Record<string, string>): Promise<Json> {
  const db = await getDb();
  const key = createHash("sha256").update(JSON.stringify(Object.entries(params).sort())).digest("hex");
  const [hit] = await db.select().from(schema.serpCache).where(eq(schema.serpCache.key, key)).limit(1);
  if (hit && Date.now() - Date.parse(hit.fetchedAt) < CACHE_MS) return hit.response as Json;

  // Reserve one call atomically, so concurrent runs can't overshoot the budget.
  const budget = monthlyBudget();
  const [reserved] = await db
    .insert(schema.serpUsage)
    .values({ month: month(), calls: 1 })
    .onConflictDoUpdate({ target: schema.serpUsage.month, set: { calls: sql`${schema.serpUsage.calls} + 1` }, setWhere: sql`${schema.serpUsage.calls} < ${budget}` })
    .returning({ calls: schema.serpUsage.calls });
  if (!reserved || reserved.calls > budget) {
    const { used } = await serpUsage();
    throw new SerpBudgetExceeded(used, budget);
  }
  logEvent("serpapi.call", { engine: params.engine, used: reserved.calls, budget });
  const response = await transport(params);
  await db
    .insert(schema.serpCache)
    .values({ key, engine: params.engine, response, fetchedAt: nowIso() })
    .onConflictDoUpdate({ target: schema.serpCache.key, set: { response, fetchedAt: nowIso() } });
  return response;
}

export async function searchShopping(q: string): Promise<ShoppingCard[]> {
  return mapShoppingResults(await serpCall({ engine: "google_shopping", q, ...HU }));
}

export async function productStores(pageToken: string): Promise<StoreListing[]> {
  return mapImmersiveStores(await serpCall({ engine: "google_immersive_product", page_token: pageToken, more_stores: "true", gl: HU.gl, hl: HU.hl }));
}

export interface SiteResult {
  url: string;
  title: string;
  snippet?: string;
}

/** Google web search results (organic). */
export function mapOrganicResults(json: Json): SiteResult[] {
  const rows = Array.isArray(json.organic_results) ? (json.organic_results as Json[]) : [];
  return rows
    .map((r) => ({ url: s(r.link) ?? "", title: (s(r.title) ?? "").replace(/\s+[-|–]\s+[^-|–]{2,40}$/, ""), snippet: s(r.snippet) ?? undefined }))
    .filter((r) => /^https?:\/\//.test(r.url) && r.title);
}

/**
 * Google web search restricted to the given stores: "Garmin Venu 3 (site:emag.hu OR site:pcx.hu …)".
 * Far steadier than Google Shopping HU, and it returns the stores' own product links directly.
 */
export async function searchStoreSites(q: string, hosts: string[]): Promise<SiteResult[]> {
  const sites = hosts.map((h) => `site:${h}`).join(" OR ");
  return mapOrganicResults(await serpCall({ engine: "google", q: `${q} (${sites})`, ...HU, num: "20" }));
}

/** Plain Google web search for Hungary (no site filter), comparison sites excluded. */
export async function searchWeb(q: string): Promise<SiteResult[]> {
  return mapOrganicResults(await serpCall({ engine: "google", q: `${q} -site:arukereso.hu -site:argep.hu`, ...HU, num: "20" }));
}
