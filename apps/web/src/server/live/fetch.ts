import { canonicalizeUrl, htmlToRawPage, parseProduct, type ExtractedProduct } from "@lurk/shared";

/**
 * Polite store-page fetcher (architecture §6.8). Generic user agent, robots.txt per store,
 * at most one request per store every ~3 s, 10 s timeout, 2 MB cap, conditional requests.
 * Never bypasses anti-bot measures: a challenge or 403 is reported as `blocked`.
 * Page text is untrusted: only the parser's structured fields leave this module.
 */

export const USER_AGENT = "LurkBot/0.1";
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const ROBOTS_TTL_MS = 6 * 60 * 60 * 1000;

/** Price-comparison sites: never fetched (CLAUDE.md). */
const NEVER_FETCH = ["arukereso.hu", "argep.hu", "themacindex.com"];

export type FetchFailure = "blocked" | "not_found" | "no_product_data" | "currency_not_huf" | "timeout" | "error";

export type PageResult =
  | { ok: true; notModified: false; product: ExtractedProduct; finalUrl: string; etag: string | null; lastModified: string | null }
  | { ok: true; notModified: true; finalUrl: string }
  | { ok: false; reason: FetchFailure; detail: string; finalUrl: string; /** Name candidates from a readable page without a usable price: structured name, h1, <title> (untrusted). */ titles?: string[] };

export interface FetchDeps {
  fetch: typeof fetch;
  /** Minimum gap between two requests to the same host. */
  gapMs: number;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

const defaultDeps = (): FetchDeps => ({
  fetch: globalThis.fetch.bind(globalThis),
  gapMs: Number(process.env.LIVE_FETCH_GAP_MS ?? 3000),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
});

let deps: FetchDeps | null = null;
const getDeps = () => (deps ??= defaultDeps());

/** Tests only. */
export function setFetchDeps(d: Partial<FetchDeps> | null): void {
  deps = d ? { ...defaultDeps(), ...d } : null;
  robotsCache.clear();
  lastHit.clear();
}

export function isNeverFetchHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return NEVER_FETCH.some((d) => h === d || h.endsWith(`.${d}`));
}

// ---- per-host rate limit -------------------------------------------------------------------

const lastHit = new Map<string, number>();

async function waitTurn(host: string): Promise<void> {
  const d = getDeps();
  const prev = lastHit.get(host);
  const slot = prev == null ? d.now() : Math.max(prev + d.gapMs, d.now());
  // Reserve the slot before sleeping so concurrent callers queue up behind it.
  lastHit.set(host, slot);
  if (slot > d.now()) await d.sleep(slot - d.now());
}

// ---- robots.txt ----------------------------------------------------------------------------

interface Rules {
  allow: string[];
  disallow: string[];
}
const robotsCache = new Map<string, { rules: Rules; at: number }>();

/** Groups that apply to us: "lurkbot" if present, else "*". Longest matching path wins; Allow wins ties. */
export function parseRobots(txt: string, agent = "lurkbot"): Rules {
  const groups: { agents: string[]; rules: Rules }[] = [];
  let cur: { agents: string[]; rules: Rules } | null = null;
  let lastWasAgent = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*$/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2];
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: { allow: [], disallow: [] } };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "disallow" && val) cur.rules.disallow.push(val);
    if (key === "allow" && val) cur.rules.allow.push(val);
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  return { allow: chosen.flatMap((g) => g.rules.allow), disallow: chosen.flatMap((g) => g.rules.disallow) };
}

function ruleMatches(rule: string, path: string): number {
  const anchored = rule.endsWith("$");
  const body = (anchored ? rule.slice(0, -1) : rule).split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path) ? rule.length : -1;
}

export function robotsAllows(rules: Rules, path: string): boolean {
  const allow = Math.max(-1, ...rules.allow.map((r) => ruleMatches(r, path)));
  const disallow = Math.max(-1, ...rules.disallow.map((r) => ruleMatches(r, path)));
  return disallow < 0 || allow >= disallow;
}

async function rulesFor(origin: string): Promise<Rules | "unreachable"> {
  const d = getDeps();
  const hit = robotsCache.get(origin);
  if (hit && d.now() - hit.at < ROBOTS_TTL_MS) return hit.rules;
  let rules: Rules;
  try {
    await waitTurn(new URL(origin).host);
    const res = await d.fetch(`${origin}/robots.txt`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
    if (res.ok) rules = parseRobots(await res.text());
    else if (res.status >= 400 && res.status < 500) rules = { allow: [], disallow: [] }; // no robots.txt: allowed
    else return "unreachable";
  } catch {
    return "unreachable";
  }
  robotsCache.set(origin, { rules, at: d.now() });
  return rules;
}

// ---- fetch ---------------------------------------------------------------------------------

async function readCapped(res: Response): Promise<string | null> {
  if (!res.body) return await res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

/** Google grounding redirect links: vertexaisearch.cloud.google.com/grounding-api-redirect/… */
export function isSearchRedirect(u: URL): boolean {
  return u.hostname === "vertexaisearch.cloud.google.com" && u.pathname.startsWith("/grounding-api-redirect/");
}

async function resolveSearchRedirect(url: string): Promise<string | null> {
  const d = getDeps();
  try {
    const res = await d.fetch(url, { method: "GET", headers: { "User-Agent": USER_AGENT }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    await res.body?.cancel().catch(() => undefined);
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    return loc ? new URL(loc, url).href : null;
  } catch {
    return null;
  }
}

const CHALLENGE = /just a moment|checking your browser|cf-chl|captcha|are you a robot|access denied/i;

const fail = (reason: FetchFailure, detail: string, finalUrl: string, titles: string[] = []): PageResult => ({ ok: false, reason, detail, finalUrl, titles });

/**
 * Fetch a store's product page (following redirects to the final store URL) and parse it.
 * Each hop is checked against the never-fetch list and that host's robots.txt.
 */
export async function fetchProductPage(url: string, validators: { etag?: string | null; lastModified?: string | null } = {}): Promise<PageResult> {
  const d = getDeps();
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      return fail("error", "invalid URL", current);
    }
    if (!/^https?:$/.test(u.protocol)) return fail("error", "unsupported URL scheme", current);
    if (isNeverFetchHost(u.hostname)) return fail("blocked", "price-comparison site: never fetched", current);
    if (isSearchRedirect(u)) {
      // Google's search-source redirect (what a click on a search result goes through): read only the
      // redirect target, never content; the destination store's own robots.txt then applies as usual.
      const target = await resolveSearchRedirect(current);
      if (!target) return fail("error", "search redirect without a target", current);
      current = target;
      continue;
    }
    const rules = await rulesFor(u.origin);
    if (rules === "unreachable") return fail("blocked", "robots.txt unreachable", current);
    if (!robotsAllows(rules, u.pathname + u.search)) return fail("blocked", "disallowed by robots.txt", current);

    await waitTurn(u.host);
    let res: Response;
    try {
      const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml", "Accept-Language": "hu-HU,hu;q=0.9,en;q=0.5" };
      if (hop === 0 && validators.etag) headers["If-None-Match"] = validators.etag;
      if (hop === 0 && validators.lastModified) headers["If-Modified-Since"] = validators.lastModified;
      res = await d.fetch(current, { headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      const name = (e as Error).name;
      return fail(name === "TimeoutError" || name === "AbortError" ? "timeout" : "error", (e as Error).message, current);
    }
    if (res.status >= 300 && res.status < 400 && res.status !== 304) {
      const loc = res.headers.get("location");
      if (!loc) return fail("error", `redirect ${res.status} without location`, current);
      current = new URL(loc, current).href;
      continue;
    }
    if (res.status === 304) return { ok: true, notModified: true, finalUrl: current };
    if (res.status === 404 || res.status === 410) return fail("not_found", `HTTP ${res.status}`, current);
    if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 503) return fail("blocked", `HTTP ${res.status}`, current);
    if (!res.ok) return fail("error", `HTTP ${res.status}`, current);
    const type = res.headers.get("content-type") ?? "";
    if (type && !/html|xml/i.test(type)) return fail("no_product_data", `content-type ${type}`, current);
    let html: string | null;
    try {
      html = await readCapped(res);
    } catch (e) {
      const name = (e as Error).name;
      return fail(name === "TimeoutError" || name === "AbortError" ? "timeout" : "error", (e as Error).message, current);
    }
    if (html == null) return fail("error", "page larger than 2 MB", current);

    const raw = htmlToRawPage(html, current);
    const product = parseProduct(raw, canonicalizeUrl);
    const titles = [product.title, raw.h1, raw.documentTitle].filter((t): t is string => !!t?.trim());
    if (product.price == null) {
      if (CHALLENGE.test(product.title)) return fail("blocked", "anti-bot challenge page", current);
      return fail("no_product_data", "no structured price on the page", current, titles);
    }
    const currency = product.currency?.toUpperCase() ?? (u.hostname.endsWith(".hu") ? "HUF" : null);
    if (currency !== "HUF") return fail("currency_not_huf", `price in ${product.currency ?? "unknown currency"}`, current, titles);
    product.currency = "HUF";
    return { ok: true, notModified: false, product, finalUrl: current, etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
  }
  return fail("error", "too many redirects", current);
}
