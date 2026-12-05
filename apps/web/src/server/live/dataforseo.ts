import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "../db";
import { logEvent } from "../log";
import { nowIso } from "../ids";
import { isNeverFetchHost } from "./fetch";
import { nameFromUrl } from "./product-name";
import { stripTracking, type SiteResult } from "./serpapi";

/**
 * DataForSEO SERP client (WP11): Google organic results for Hungary in Live mode.
 * Since Aug 2026 Google wraps result links in click-through redirects (google.com/goto?url=…). The search
 * itself takes ~6 s; the store-looking results are then turned into store URLs by DataForSEO's goto URL
 * converter, in small parallel batches (~10–30 s; `resolve_goto_urls` on the search would add ~1 min and fails
 * more often). Only links, titles and snippets are used; prices
 * always come from the store pages. Results are cached for 24 h per query, and calls stop at
 * DATAFORSEO_MONTHLY_BUDGET.
 */

const ENDPOINT = "https://api.dataforseo.com/v3/serp/google/organic/live/advanced";
const CONVERTER = "https://api.dataforseo.com/v3/appendix/goto_url_converter";
const CACHE_MS = 24 * 60 * 60 * 1000;
const DEPTH = 20;
/** Links per converter request: one request runs its tasks one after another, so small batches run in parallel. */
const CONVERT_BATCH = 4;
/** Tries per query: a second failure falls back to SerpApi (see finder.ts) rather than waiting longer. */
const ATTEMPTS = 2;
/** Pause before retry n (ms): DataForSEO's transient errors clear up within seconds. Tests set it to 0. */
let retryPauseMs = 2000;
/** Hosts that never sell the product: skipped before any link is converted. */
const NOT_A_STORE = /(^|\.)(google\.[a-z.]+|youtube\.com|facebook\.com|instagram\.com|wikipedia\.org|reddit\.com|tiktok\.com)$/;

type Json = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export class DataForSeoBudgetExceeded extends Error {}

/** An organic result before its link is resolved. `host` comes from the breadcrumb when the link is a Google redirect. */
export interface RawOrganic {
  link: string;
  host: string | null;
  title: string;
  snippet?: string;
}

export const isGoogleRedirect = (url: string) => /^https:\/\/(www\.)?google\.com\/goto\?/.test(url);

function hostOf(url: string | null): string | null {
  try {
    return url ? new URL(url).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Organic items from a Live/Advanced response. A failed task is an error, an empty result is not. */
export function mapDataForSeoOrganic(json: Json): RawOrganic[] {
  const task = (Array.isArray(json.tasks) ? (json.tasks as Json[]) : [])[0];
  if (!task) throw new Error(`DataForSEO: no task in the response (${String(json.status_code ?? "?")} ${String(json.status_message ?? "")})`);
  // 40106 "partial results" still carries results. 40102 "No Search Results" is thrown so it gets retried
  // (DataForSEO returns it now and then for queries that do have results); the caller treats a repeat as empty.
  if (task.status_code !== 20000 && task.status_code !== 40106) throw new Error(`DataForSEO ${String(task.status_code)}: ${String(task.status_message ?? "task failed")}`);
  const result = (Array.isArray(task.result) ? (task.result as Json[]) : [])[0];
  const items = Array.isArray(result?.items) ? (result.items as Json[]) : [];
  const out: RawOrganic[] = [];
  for (const r of items) {
    const link = s(r.url);
    if (r.type !== "organic" || !link || !/^https?:\/\//.test(link)) continue;
    // "https://www.bestbyte.hu › okosora › …": the store's host, when `url` is Google's redirect.
    const host = isGoogleRedirect(link) ? hostOf(s(r.breadcrumb)?.split(/\s+›/)[0] ?? null) : hostOf(link);
    out.push({ link, host, title: (s(r.title) ?? "").replace(/\s+[-|–]\s+[^-|–]{2,40}$/, ""), snippet: s(r.description) ?? undefined });
  }
  return out;
}

type Transport = (endpoint: string, tasks: Json[]) => Promise<Json>;

const httpTransport: Transport = async (endpoint, tasks) => {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) throw new Error("DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD are not set (DataForSEO dashboard → API Access)");
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}`, "Content-Type": "application/json" },
    body: JSON.stringify(tasks),
    signal: AbortSignal.timeout(90_000),
  });
  const body = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok || body.status_code !== 20000) throw new Error(`DataForSEO ${String(body.status_code ?? res.status)}: ${String(body.status_message ?? "request failed").slice(0, 200)}`);
  return body;
};

let transport: Transport = httpTransport;
/** Tests only: replace the network calls. */
export function setDataForSeoTransport(t: Transport | null, pauseMs = 0): void {
  transport = t ?? httpTransport;
  retryPauseMs = t ? pauseMs : 2000;
}

/** "Internal SE Server Error" (40101) and the like are transient and not charged: try again. */
async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      const msg = (e as Error).message;
      // "No Search Results" (40102) is retried once: it's sometimes wrong, but usually means what it says.
      const limit = /DataForSEO 40102/.test(msg) ? 2 : ATTEMPTS;
      if (attempt >= limit || !/DataForSEO (401|50)\d\d/.test(msg)) throw e;
      logEvent("dataforseo.retry", { attempt, error: msg.slice(0, 120) });
      await new Promise((r) => setTimeout(r, retryPauseMs * attempt));
    }
  }
}

/** goto link → store URL (null when DataForSEO couldn't resolve it). A failed batch only loses its own links. */
async function convertGoto(links: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const batches = Array.from({ length: Math.ceil(links.length / CONVERT_BATCH) }, (_, i) => links.slice(i * CONVERT_BATCH, (i + 1) * CONVERT_BATCH));
  await Promise.all(
    batches.map(async (goto_urls) => {
      try {
        const body = await withRetry(() => transport(CONVERTER, [{ goto_urls }]));
        const task = ((body.tasks as Json[] | undefined) ?? [])[0];
        for (const r of (task?.result as Json[] | undefined) ?? []) {
          const from = s(r.goto);
          if (from) out.set(from, s(r.url));
        }
      } catch (e) {
        logEvent("dataforseo.convert_failed", { links: goto_urls.length, error: (e as Error).message.slice(0, 120) });
      }
    }),
  );
  return out;
}

/** Store links for the organic results: non-store hosts skipped, goto links converted, trackers removed. */
export async function resolveOrganic(rows: RawOrganic[]): Promise<SiteResult[]> {
  const keep = rows.filter((r) => r.host && !isNeverFetchHost(r.host) && !NOT_A_STORE.test(r.host));
  const resolved = await convertGoto(keep.filter((r) => isGoogleRedirect(r.link)).map((r) => r.link));
  const out: SiteResult[] = [];
  for (const r of keep) {
    const target = isGoogleRedirect(r.link) ? resolved.get(r.link) : r.link;
    if (!target || !/^https?:\/\//.test(target) || isGoogleRedirect(target) || isNeverFetchHost(hostOf(target) ?? "")) continue;
    const url = stripTracking(target);
    // Google sometimes shows the URL itself as the title: name it from the link instead.
    const title = /^https?:\/\//.test(r.title) ? (nameFromUrl(url) ?? r.title) : r.title;
    if (title) out.push({ url, title, ...(r.snippet ? { snippet: r.snippet } : {}) });
  }
  return out;
}

const monthlyBudget = () => Number(process.env.DATAFORSEO_MONTHLY_BUDGET ?? 1000);

/** Plain Google web search for Hungary, comparison sites excluded. Cached 24 h; a miss counts against the budget. */
export async function dataForSeoSearchWeb(q: string): Promise<SiteResult[]> {
  const task: Json = { keyword: `${q} -site:arukereso.hu -site:argep.hu`, location_name: "Hungary", language_code: "hu", device: "desktop", depth: DEPTH };
  const db = await getDb();
  const key = createHash("sha256").update(JSON.stringify(["dataforseo", ENDPOINT, task])).digest("hex");
  const [hit] = await db.select().from(schema.serpCache).where(eq(schema.serpCache.key, key)).limit(1);
  // The cache holds the resolved store links: Google's redirect links are tied to a session.
  if (hit && Date.now() - Date.parse(hit.fetchedAt) < CACHE_MS) return (hit.response as { results: SiteResult[] }).results;

  const month = `dataforseo:${nowIso().slice(0, 7)}`;
  const budget = monthlyBudget();
  const [reserved] = await db
    .insert(schema.serpUsage)
    .values({ month, calls: 1 })
    .onConflictDoUpdate({ target: schema.serpUsage.month, set: { calls: sql`${schema.serpUsage.calls} + 1` }, setWhere: sql`${schema.serpUsage.calls} < ${budget}` })
    .returning({ calls: schema.serpUsage.calls });
  if (!reserved || reserved.calls > budget) throw new DataForSeoBudgetExceeded(`DataForSEO monthly budget reached (${budget})`);
  let rows: RawOrganic[];
  try {
    rows = await withRetry(async () => mapDataForSeoOrganic(await transport(ENDPOINT, [task]))).catch((e: Error) => {
      if (/DataForSEO 40102/.test(e.message)) return [];
      throw e;
    });
  } catch (e) {
    // A failed call isn't a search: give the reserved budget back.
    await db.update(schema.serpUsage).set({ calls: sql`${schema.serpUsage.calls} - 1` }).where(eq(schema.serpUsage.month, month));
    throw e;
  }
  const results = await resolveOrganic(rows);
  logEvent("dataforseo.call", { used: reserved.calls, budget, organic: rows.length, results: results.length });
  const response = { results };
  await db
    .insert(schema.serpCache)
    .values({ key, engine: "dataforseo_google_organic", response, fetchedAt: nowIso() })
    .onConflictDoUpdate({ target: schema.serpCache.key, set: { response, fetchedAt: nowIso() } });
  return results;
}
