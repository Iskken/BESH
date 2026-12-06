import { parsePrice } from "@lurk/shared";
import { logEvent } from "../log";
import { isNeverFetchHost } from "./fetch";
import { cleanTitle } from "./product-name";
import { HU, serpCall } from "./serpapi";
import { hostOf, type Reading } from "./store";

/**
 * Search-API price fallback for tracked pages that direct fetch cannot read (403, anti-bot,
 * client-rendered pages, timeouts). Queries DataForSEO or SerpApi without `site:` (since Google
 * suppresses rich snippets when `site:` is present) and parses only structured snippet/price data
 * from strictly matched store URLs. Missing stock is always `null` (never fabricated).
 */

const DATAFORSEO_ENDPOINT = "https://api.dataforseo.com/v3/serp/google/organic/live/advanced";

const PATH_STOP_SEGMENTS = new Set([
  "en",
  "hu",
  "de",
  "sk",
  "cz",
  "ro",
  "product",
  "products",
  "termek",
  "termekek",
  "pd",
  "p",
  "dp",
  "gp",
  "item",
  "shop",
  "c",
  "kategoria",
]);

const TOKEN_STOP_WORDS = new Set(["htm", "html", "php", "aspx", "jsp", "www", "http", "https"]);

const NOISE_PATH_RE = /\/(velemenyek|reviews?|kereses|kereso|search)\b/i;

const NEGATIVE_STOCK_RE = /nincs rakt[aá]ron|nincs k[eé]szleten|elfogyott|nem el[eé]rhet[oő]|out of stock|sold out/i;
const PREORDER_STOCK_RE = /el[oő]rendelhet[oő]|rendel[eé]sre|pre-?order|backorder/i;
const POSITIVE_STOCK_RE = /rakt[aá]ron|k[eé]szleten|azonnal|in stock|k[uü]ls[oő] rakt[aá]ron|utols[oő] darab/i;

const SHIPPING_RE = /sz[aá]ll[ií]t|delivery|shipping/i;
const FREE_SHIPPING_RE = /ingyenes|free/i;
const RETURN_POLICY_RE = /visszak[uü]ld|napig/i;
const HUF_CURRENCY_RE = /(?:\b(?:ft|forint|huf)\b|\d\s*ft\b)/i;
const NON_HUF_CURRENCY_RE = /(?:€|£|\$|\b(?:eur|usd|gbp|czk|ron|pln|chf)\b)/i;
const HUF_PRICE_CAPTURE_RE = /(\d[\d\s\u00a0\u202f.,]*)\s*(?:ft|forint|huf)\b/i;

let dataForSeoUnverified = false;

/** Tests only: reset module-level DataForSEO unverified flag. */
export function resetApiFallbackStateForTests(): void {
  dataForSeoUnverified = false;
}

function foldAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Extract product ID / SKU codes from a URL (Alza `d13242132`, Aqua `t1397928`, eMAG `/pd/DWG4FYYBM`, Garmin `010-02784-01`, `-\d{5,}`). */
export function extractProductCodes(url: string): string[] {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return [];
  }
  const codes: string[] = [];
  const seen = new Set<string>();
  const add = (c: string) => {
    const clean = c.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      codes.push(clean);
    }
  };

  const full = `${u.pathname} ${u.search}`;
  const pdMatch = u.pathname.match(/\/pd\/([a-z0-9]{4,})/i);
  if (pdMatch) add(pdMatch[1]);

  for (const m of full.matchAll(/\b([dtp]\d{5,})\b/gi)) add(m[1]);
  for (const m of full.matchAll(/\b(\d{3}-\d{5}-\d{2})\b/g)) add(m[1]);
  for (const m of u.pathname.matchAll(/-(\d{5,})(?=[./?]|$)/g)) add(m[1]);

  for (const seg of u.pathname.split("/")) {
    const base = seg.replace(/\.(html?|php|aspx?|jsp)$/i, "");
    for (const part of base.split(/[-_+]+/)) {
      if (part.length >= 5 && /[a-z]/i.test(part) && /\d/.test(part) && !TOKEN_STOP_WORDS.has(part.toLowerCase())) {
        add(part);
      }
    }
  }
  return codes;
}

function tokenize(text: string): string[] {
  return foldAccents(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}-]+/gu, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ""))
    .filter((t) => t.length > 0 && !TOKEN_STOP_WORDS.has(t) && !PATH_STOP_SEGMENTS.has(t));
}

function slugTokensFromUrl(url: string): string[] {
  try {
    const u = new URL(url);
    const out: string[] = [];
    for (const seg of decodeURIComponent(u.pathname).split("/")) {
      const cleaned = seg.replace(/\.(html?|php|aspx?|jsp)$/i, "");
      if (!cleaned || PATH_STOP_SEGMENTS.has(cleaned.toLowerCase())) continue;
      for (const part of cleaned.split(/[-_+]+/)) {
        const lower = foldAccents(part).toLowerCase();
        if (!lower || TOKEN_STOP_WORDS.has(lower) || PATH_STOP_SEGMENTS.has(lower)) continue;
        if (lower.length >= 2 || /^\d$/.test(lower)) out.push(part);
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Build a `host keywords` query without `site:` so Google keeps rich_snippet extensions. */
export function buildFallbackQuery(url: string, knownTitle?: string | null): string {
  const host = hostOf(url).toLowerCase();
  const tokens: string[] = [];
  const seen = new Set<string>();
  const add = (tok: string) => {
    const norm = foldAccents(tok).toLowerCase();
    if (!norm || TOKEN_STOP_WORDS.has(norm) || seen.has(norm)) return;
    if (norm.length < 2 && !/^\d$/.test(norm)) return;
    seen.add(norm);
    tokens.push(tok);
  };

  for (const code of extractProductCodes(url)) add(code);
  for (const tok of slugTokensFromUrl(url)) add(tok);
  if (knownTitle) {
    const cleaned = cleanTitle(knownTitle, host) ?? knownTitle;
    for (const tok of tokenize(cleaned)) add(tok);
  }

  const keywords = tokens.slice(0, 12);
  return keywords.length ? `${host} ${keywords.join(" ")}` : host;
}

function hostMatches(targetHost: string, candidateHost: string): boolean {
  const t = targetHost.toLowerCase();
  const c = candidateHost.toLowerCase();
  if (!t || !c) return false;
  if (c.startsWith("b2b.") && !t.startsWith("b2b.")) return false;
  return c === t || c.endsWith(`.${t}`) || t.endsWith(`.${c}`);
}

function normalizedPath(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/+$/, "").toLowerCase() || "/";
  } catch {
    return "";
  }
}

/** Strict URL + title matching against organic candidates. */
export function matchesCandidateResult(
  targetUrl: string,
  knownTitle: string | null | undefined,
  candidateUrl: string,
  candidateTitle?: string | null,
): boolean {
  let targetU: URL;
  let candU: URL;
  try {
    targetU = new URL(targetUrl);
    candU = new URL(candidateUrl);
  } catch {
    return false;
  }
  const targetHost = hostOf(targetU.href).toLowerCase();
  const candHost = hostOf(candU.href).toLowerCase();
  if (!hostMatches(targetHost, candHost)) return false;
  if (NOISE_PATH_RE.test(candU.pathname)) return false;

  if (normalizedPath(targetU.href) === normalizedPath(candU.href)) return true;

  const targetCodes = new Set(extractProductCodes(targetU.href).map((c) => c.toLowerCase()));
  if (targetCodes.size > 0) {
    for (const code of extractProductCodes(candU.href)) {
      if (targetCodes.has(code.toLowerCase())) return true;
    }
  }

  const targetTokens = new Set<string>();
  for (const t of slugTokensFromUrl(targetU.href)) targetTokens.add(foldAccents(t).toLowerCase());
  if (knownTitle) {
    const cleaned = cleanTitle(knownTitle, targetHost) ?? knownTitle;
    for (const t of tokenize(cleaned)) targetTokens.add(t);
  }
  if (targetTokens.size === 0) return false;

  const candTokens = new Set<string>();
  for (const t of slugTokensFromUrl(candU.href)) candTokens.add(foldAccents(t).toLowerCase());
  if (candidateTitle) {
    const cleaned = cleanTitle(candidateTitle, candHost) ?? candidateTitle;
    for (const t of tokenize(cleaned)) candTokens.add(t);
  }

  let matched = 0;
  for (const t of targetTokens) if (candTokens.has(t)) matched++;
  return matched / targetTokens.size >= 0.5;
}

function parseHufAmount(text: string): number | null {
  if (NON_HUF_CURRENCY_RE.test(text) && !HUF_CURRENCY_RE.test(text)) return null;
  if (!HUF_CURRENCY_RE.test(text)) return null;
  const m = text.match(HUF_PRICE_CAPTURE_RE);
  if (!m) return null;
  const val = parsePrice(m[1]);
  return val != null && val > 0 ? val : null;
}

/** Parse SerpApi/DataForSEO `rich_snippet` extension strings into a Reading. Never fabricates stock. */
export function parseRichSnippetExtensions(extensions: string[]): Reading | null {
  let price: number | null = null;
  let shipping: number | null = null;
  let inStock: boolean | null = null;

  for (const raw of extensions) {
    const s = raw.trim();
    if (!s) continue;

    if (NEGATIVE_STOCK_RE.test(s)) {
      inStock = false;
    } else if (PREORDER_STOCK_RE.test(s)) {
      if (inStock === null) inStock = null;
    } else if (POSITIVE_STOCK_RE.test(s)) {
      if (inStock === null) inStock = true;
    }

    if (SHIPPING_RE.test(s)) {
      if (FREE_SHIPPING_RE.test(s)) {
        shipping = 0;
      } else if (HUF_CURRENCY_RE.test(s)) {
        const shipPrice = parseHufAmount(s);
        if (shipPrice != null) shipping = shipPrice;
      }
      continue;
    }

    if (RETURN_POLICY_RE.test(s)) continue;

    if (price == null && HUF_CURRENCY_RE.test(s)) {
      price = parseHufAmount(s);
    }
  }

  if (price == null || price <= 0) return null;
  return { price, shipping, inStock };
}

type Json = Record<string, unknown>;

function collectExtensions(richSnippet: unknown): string[] {
  if (!richSnippet || typeof richSnippet !== "object") return [];
  const rs = richSnippet as Json;
  const top = (rs.top as Json | undefined)?.extensions;
  const bottom = (rs.bottom as Json | undefined)?.extensions;
  const out: string[] = [];
  if (Array.isArray(top)) for (const x of top) if (typeof x === "string") out.push(x);
  if (Array.isArray(bottom)) for (const x of bottom) if (typeof x === "string") out.push(x);
  return out;
}

type FallbackTransport = (endpoint: string, login: string, password: string, body: unknown) => Promise<Json>;

const defaultDfsTransport: FallbackTransport = async (endpoint, login, password, body) => {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  return (await res.json().catch(() => ({}))) as Json;
};

let dfsTransport: FallbackTransport = defaultDfsTransport;

/** Tests only: replace the DataForSEO fallback HTTP call. */
export function setApiFallbackDfsTransport(t: FallbackTransport | null): void {
  dfsTransport = t ?? defaultDfsTransport;
}

async function tryDataForSeo(url: string, knownTitle: string | null | undefined, q: string): Promise<{ reading: Reading; sourceLabel: string } | null> {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password || dataForSeoUnverified) return null;

  let body: Json;
  try {
    body = await dfsTransport(DATAFORSEO_ENDPOINT, login, password, [
      { keyword: q, location_name: "Hungary", language_code: "hu", device: "desktop", depth: 5 },
    ]);
  } catch (e) {
    logEvent("live.api_fallback_error", { provider: "dataforseo", error: (e as Error).message.slice(0, 120) });
    return null;
  }

  if (body.status_code === 40104) {
    dataForSeoUnverified = true;
    logEvent("live.api_fallback_unverified", { provider: "dataforseo", status: 40104 });
    return null;
  }

  const task = (Array.isArray(body.tasks) ? (body.tasks as Json[]) : [])[0];
  if (!task || (task.status_code !== 20000 && task.status_code !== 40106)) return null;
  const result = (Array.isArray(task.result) ? (task.result as Json[]) : [])[0];
  const items = Array.isArray(result?.items) ? (result.items as Json[]) : [];

  for (const item of items) {
    if (item.type !== "organic") continue;
    const link = typeof item.url === "string" ? item.url : "";
    const title = typeof item.title === "string" ? item.title : null;
    if (!link || !matchesCandidateResult(url, knownTitle, link, title)) continue;

    const extensions = collectExtensions(item.rich_snippet);
    if (extensions.length) {
      const reading = parseRichSnippetExtensions(extensions);
      if (reading) return { reading, sourceLabel: "dataforseo_serp" };
    }

    const priceObj = item.price as Json | undefined;
    if (priceObj && typeof priceObj === "object") {
      const displayed = typeof priceObj.displayed_price === "string" ? priceObj.displayed_price : null;
      const currency = typeof priceObj.currency === "string" ? priceObj.currency.toUpperCase() : null;
      let price: number | null = displayed ? parseHufAmount(displayed) : null;
      if (price == null && typeof priceObj.current === "number" && Number.isFinite(priceObj.current) && priceObj.current > 0) {
        if (currency === "HUF" || currency === "FT") price = Math.round(priceObj.current);
      }
      if (price != null && price > 0) {
        return { reading: { price, shipping: null, inStock: null }, sourceLabel: "dataforseo_serp" };
      }
    }
  }
  return null;
}

async function trySerpApi(url: string, knownTitle: string | null | undefined, q: string): Promise<{ reading: Reading; sourceLabel: string } | null> {
  if (!process.env.SERPAPI_API_KEY) return null;

  let json: Json;
  try {
    json = await serpCall({ engine: "google", q, ...HU });
  } catch (e) {
    logEvent("live.api_fallback_error", { provider: "serpapi", error: (e as Error).message.slice(0, 120) });
    return null;
  }

  const rows = Array.isArray(json.organic_results) ? (json.organic_results as Json[]) : [];
  for (const r of rows) {
    const link = typeof r.link === "string" ? r.link : "";
    const title = typeof r.title === "string" ? r.title : null;
    if (!link || !matchesCandidateResult(url, knownTitle, link, title)) continue;

    const extensions = collectExtensions(r.rich_snippet);
    if (!extensions.length) continue;
    const reading = parseRichSnippetExtensions(extensions);
    if (reading) return { reading, sourceLabel: "serpapi_rich_snippet" };
  }
  return null;
}

/**
 * Try DataForSEO then SerpApi Google organic search to recover a HUF price when direct fetching fails.
 */
export async function fetchPriceViaApiFallback(
  url: string,
  knownTitle?: string | null,
): Promise<{ reading: Reading; sourceLabel: string } | null> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (isNeverFetchHost(hostOf(url))) return null;

  const hasDfs = Boolean(process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD && !dataForSeoUnverified);
  const hasSerp = Boolean(process.env.SERPAPI_API_KEY);
  if (!hasDfs && !hasSerp) return null;

  const q = buildFallbackQuery(url, knownTitle);
  const dfs = await tryDataForSeo(url, knownTitle, q);
  if (dfs) return dfs;
  return trySerpApi(url, knownTitle, q);
}
