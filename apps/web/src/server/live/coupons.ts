import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { nowIso } from "../ids";
import { HU, serpCall } from "./serpapi";

export interface CouponItem {
  code: string;
  discountText: string | null;
  description: string;
  minSpend: number | null;
  currency: string;
  expiresAt: string | null;
  source: string;
  sourceUrl: string;
  verified: boolean;
  active: boolean;
  disableReason: string | null;
}

export interface StoreProgram {
  name: string;
  kind: "loyalty" | "cashback" | "promo";
  description: string;
  url: string;
  store: string;
}

export interface StoreCouponsResult {
  store: string;
  coupons: CouponItem[];
  activeCoupons: CouponItem[];
  programs: StoreProgram[];
  checkedAt: string;
}

const MAX_BATCH_STORES = 6;
const OPENAI_TIMEOUT_MS = 8_000;
const COUPON_CACHE_MS = 24 * 60 * 60 * 1000;

/** Normalize a product URL or store name into a canonical store key (e.g. "alza.hu"). */
export function normalizeStoreKey(url?: string | null, store?: string | null): string {
  const rawUrl = url?.trim();
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.hostname) return u.hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      // Fall through to store fallback.
    }
  }

  const rawStore = store?.trim();
  if (!rawStore) return "";

  if (rawStore.includes(".") && !/\s/.test(rawStore)) {
    try {
      const u = new URL(rawStore.startsWith("http") ? rawStore : `https://${rawStore}`);
      if (u.hostname) return u.hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      // Fall through to plain normalized string.
    }
  }

  return rawStore.toLowerCase().replace(/^www\./, "");
}

function brandLabel(storeKey: string): string {
  const stripped = storeKey.replace(/\.[a-z]{2,}(?:\.[a-z]{2,})?$/i, "").trim();
  return stripped || storeKey;
}

function sanitizeQuery(q: unknown): string | null {
  if (typeof q !== "string") return null;
  const cleaned = q
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^-+/, ""))
    .filter(Boolean)
    .join(" ");
  if (!cleaned || /\bsite:/i.test(cleaned)) return null;
  return cleaned;
}

/** Plan 1-2 search queries for store coupons and loyalty programs, never using `site:`. */
export async function planCouponQueries(storeKey: string, productTitle?: string | null): Promise<string[]> {
  const brand = brandLabel(storeKey);
  const fallback = [`${brand} kuponkód kedvezmény`, `${brand} hűségprogram klub kedvezmény`];

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return fallback;

  try {
    const productHint = productTitle?.trim() ? ` Product context: "${productTitle.trim().slice(0, 120)}".` : "";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-5-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Return JSON {"queries": [couponQuery, programQuery]} with 2 concise Hungarian/English Google search queries to find active coupon codes and store loyalty/club programs. Never use site: or negative -word operators.',
          },
          {
            role: "user",
            content: `Store: ${storeKey} (brand: ${brand}).${productHint}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return fallback;
    const parsed = JSON.parse(content) as { queries?: unknown };
    if (!Array.isArray(parsed.queries)) return fallback;
    const valid = parsed.queries.map(sanitizeQuery).filter((q): q is string => q !== null).slice(0, 2);
    return valid.length >= 1 ? valid : fallback;
  } catch {
    return fallback;
  }
}

const PROMO_TRIGGER_RE =
  /(?:kupon\s*k[oó]d|prom[oó]ci[oó]s\s*k[oó]d|kedvezm[eé]nyk[oó]d|voucher|promo\s*code|coupon\s*code|use\s+code|(?:code|k[oó]d)\s*:)/i;

const DELIMITED_AFTER_TRIGGER_RE =
  /(?:kupon\s*k[oó]d|prom[oó]ci[oó]s\s*k[oó]d|kedvezm[eé]nyk[oó]d|voucher|promo\s*code|coupon\s*code|use\s+code|code|k[oó]d)\s*(?:is|[:=\-])?\s*["'`«\[(\s]*([A-Za-z0-9][A-Za-z0-9_-]{2,22}[A-Za-z0-9])(?![A-Za-z0-9_-])/gi;

const QUOTED_CODE_RE = /["'`]([A-Z0-9][A-Z0-9_-]{2,22}[A-Z0-9])["'`]/g;
const GENERAL_CODE_RE = /(?<![A-Za-z0-9_-])([A-Z0-9][A-Z0-9_-]{2,22}[A-Z0-9])(?![A-Za-z0-9_-])/g;

const SPEC_SUFFIX_RE = /\d+(?:GB|TB|MB|KB|MAH|HZ|KHZ|MHZ|GHZ|MP|MM|CM|KG|WH|KWH|FPS|DPI)$/i;
const CURRENCY_SUFFIX_RE = /^\d+(?:FT|HUF|EUR|USD|GBP)$/i;

const FALSE_POSITIVES = new Set([
  "HTML",
  "HTTPS",
  "HTTP",
  "JSON",
  "UTF8",
  "UTF-8",
  "HUF",
  "EUR",
  "USD",
  "GBP",
  "FREE",
  "NULL",
  "NONE",
  "TRUE",
  "FALSE",
  "CODE",
  "PROMO",
  "KUPON",
  "KUPONKOD",
  "VOUCHER",
  "PRICE",
  "SALE",
  "AKCIO",
  "DISCOUNT",
  "CART",
  "CHECKOUT",
  "SHOP",
  "STORE",
  "HOME",
  "MENU",
  "SAMSUNG",
  "APPLE",
  "GARMIN",
  "ULTRA",
  "ALZA",
  "EMAG",
  "AQUA",
  "PEPITA",
  "HUNGARY",
  "BUDAPEST",
  "MEDIAMARKT",
  "EURONICS",
  "THIS",
  "THAT",
  "HERE",
  "YOUR",
  "WITH",
  "FROM",
  "ONLY",
  "MORE",
  "BEST",
  "DEAL",
  "DEALS",
  "OFFER",
  "SAVE",
  "INFO",
  "ORDER",
  "ONLINE",
  "EMAIL",
  "LINK",
  "PAGE",
  "SITE",
  "CLICK",
  "COPY",
  "ENTER",
  "APPLY",
  "VALID",
  "UNTIL",
  "OVER",
  "ABOVE",
  "BELOW",
  "UNDER",
  "EXTRA",
  "BONUS",
  "SUPER",
  "MEGA",
  "PLUS",
  "CLUB",
  "OLED",
  "QLED",
  "AMOLED",
  "NVME",
  "HDMI",
  "SATA",
  "PCIE",
  "XHTML",
  "WEBP",
  "JPEG",
  "GZIP",
  "CORS",
  "CSRF",
  "AUTH",
  "UUID",
]);

function isValidCandidate(raw: string, delimited: boolean): string | null {
  if (raw.length < 4 || raw.length > 24) return null;
  if (!/[A-Za-z]/.test(raw)) return null;

  const hasDigit = /\d/.test(raw);
  if (delimited) {
    if (!hasDigit && raw !== raw.toUpperCase()) return null;
  } else {
    if (!hasDigit || raw !== raw.toUpperCase()) return null;
  }

  const upper = raw.toUpperCase();
  if (FALSE_POSITIVES.has(upper)) return null;
  if (SPEC_SUFFIX_RE.test(upper)) return null;
  if (CURRENCY_SUFFIX_RE.test(upper)) return null;
  return upper;
}

function parseNumericAmount(raw: string): number | null {
  const compact = raw.replace(/[\s\u00a0]/g, "");
  const withoutThousands = compact.replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const n = Number(withoutThousands);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function detectCurrency(text: string, fallback: string): string {
  if (/\b(?:EUR)\b|€/i.test(text)) return "EUR";
  if (/\b(?:USD)\b|\$/i.test(text)) return "USD";
  if (/\b(?:GBP)\b|£/i.test(text)) return "GBP";
  if (/\b(?:HUF|Ft)\b/i.test(text)) return "HUF";
  return fallback;
}

const AMOUNT_RE = String.raw`(?:\d{1,3}(?:[\s.\u00a0]\d{3})+|\d+(?:[.,]\d+)?)`;

function extractMinSpend(text: string): number | null {
  const forwardRe = new RegExp(
    `(?:min\\.?|minimum(?:\\s+(?:spend|order))?(?:\\s+of)?|legal[áa]bb|orders?\\s+over|spend\\s+over|above)\\s*[:=]?\\s*(${AMOUNT_RE})\\s*(?:Ft|HUF|EUR|€|USD|\\$|GBP|£)?(?=\\s|$|[.,;!?)])`,
    "gi",
  );
  for (const m of text.matchAll(forwardRe)) {
    const val = parseNumericAmount(m[1]);
    if (val !== null) return val;
  }

  const huReverseRe = new RegExp(
    `(${AMOUNT_RE})\\s*(?:Ft|HUF|EUR|€|USD|\\$|GBP|£)\\s*(?:felett(?:i)?|v[áa]s[áa]rl[áa]s(?:t[óo]l|n[áa]l)|rendel[ée]s(?:t[őo]l|n[ée]l))`,
    "gi",
  );
  for (const m of text.matchAll(huReverseRe)) {
    const val = parseNumericAmount(m[1]);
    if (val !== null) return val;
  }

  return null;
}

function extractDiscountText(text: string): string | null {
  const pct = text.match(/(\d{1,2}(?:[.,]\d+)?\s*%)/);
  if (pct) return pct[1].replace(/\s+/g, " ").trim();

  const amountDiscountRe = new RegExp(
    `(${AMOUNT_RE}\\s*(?:Ft|HUF|EUR|€|USD|\\$|GBP|£))\\s*(?:off|discount|kedvezm[eé]ny(?:t|re)?|[áa]rengedm[eé]ny|j[óo]v[áa][íi]r[áa]s|visszat[eé]r[íi]t[eé]s)`,
    "i",
  );
  const amountDiscount = text.match(amountDiscountRe);
  if (amountDiscount) return amountDiscount[1].replace(/\s+/g, " ").trim();

  const prefixDiscountRe = new RegExp(
    `(?:save|sp[óo]rolj|kedvezm[eé]ny[:\\s]*|ak[áa]r)\\s*(${AMOUNT_RE}\\s*(?:Ft|HUF|EUR|€|USD|\\$|GBP|£))`,
    "i",
  );
  const prefixDiscount = text.match(prefixDiscountRe);
  if (prefixDiscount) return prefixDiscount[1].replace(/\s+/g, " ").trim();

  // Strip min-spend clauses before checking for a standalone currency discount.
  const forwardMinRe = new RegExp(
    `(?:min\\.?|minimum(?:\\s+(?:spend|order))?(?:\\s+of)?|legal[áa]bb|orders?\\s+over|spend\\s+over|above)\\s*[:=]?\\s*${AMOUNT_RE}\\s*(?:Ft|HUF|EUR|€|USD|\\$|GBP|£)?`,
    "gi",
  );
  const reverseMinRe = new RegExp(
    `${AMOUNT_RE}\\s*(?:Ft|HUF|EUR|€|USD|\\$|GBP|£)\\s*(?:felett(?:i)?|v[áa]s[áa]rl[áa]s(?:t[óo]l|n[áa]l)|rendel[ée]s(?:t[őo]l|n[ée]l))`,
    "gi",
  );
  const scrubbed = text.replace(forwardMinRe, " ").replace(reverseMinRe, " ");
  const standaloneRe = new RegExp(`(${AMOUNT_RE}\\s*(?:Ft|HUF|EUR|€|USD|\\$|GBP|£))`, "i");
  const standalone = scrubbed.match(standaloneRe);
  return standalone ? standalone[1].replace(/\s+/g, " ").trim() : null;
}

function normalizeDateParts(y: string, m: string, d: string): string | null {
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

function extractExpiresAt(text: string): string | null {
  const ymd = text.match(/\b(20\d{2})[-./]\s*(0?[1-9]|1[0-2])[-./]\s*(0?[1-9]|[12]\d|3[01])(?:\b|\s*-ig|\.)/i);
  if (ymd) return normalizeDateParts(ymd[1], ymd[2], ymd[3]);

  const dmy = text.match(/\b(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(20\d{2})\b/);
  if (dmy) return normalizeDateParts(dmy[3], dmy[2], dmy[1]);

  return null;
}

/** Extract coupon codes and promo metadata from search snippets or store text. */
export function extractCouponsFromText(
  text: string,
  source: string,
  sourceUrl: string,
  currency = "HUF",
): CouponItem[] {
  if (!text || !PROMO_TRIGGER_RE.test(text)) return [];

  const textWithoutUrls = text.replace(/https?:\/\/\S+/gi, " ");
  const codes = new Set<string>();

  for (const m of textWithoutUrls.matchAll(DELIMITED_AFTER_TRIGGER_RE)) {
    const valid = isValidCandidate(m[1], true);
    if (valid) codes.add(valid);
  }

  for (const m of textWithoutUrls.matchAll(QUOTED_CODE_RE)) {
    const valid = isValidCandidate(m[1], true);
    if (valid) codes.add(valid);
  }

  for (const m of textWithoutUrls.matchAll(GENERAL_CODE_RE)) {
    const valid = isValidCandidate(m[1], false);
    if (valid) codes.add(valid);
  }

  if (codes.size === 0) return [];

  const discountText = extractDiscountText(textWithoutUrls);
  const minSpend = extractMinSpend(textWithoutUrls);
  const expiresAt = extractExpiresAt(textWithoutUrls);
  const detectedCurrency = detectCurrency(textWithoutUrls, currency);
  const description = text.trim().slice(0, 280);

  return [...codes].map((code) => ({
    code,
    discountText,
    description,
    minSpend,
    currency: detectedCurrency,
    expiresAt,
    source,
    sourceUrl,
    verified: false,
    active: true,
    disableReason: null,
  }));
}

const CASHBACK_KW_RE = /\b(?:cashback|visszat[eé]r[íi]t[eé]s)\b/i;
const LOYALTY_KW_RE =
  /(?:alzaplus|alza\s*benefit|genius|mediamarkt\s*club|pepita\+|\b(?:club|klub|h[űu]s[eé]g\w*|loyalty|pont(?:ok|gy[űu]jt[eé]s)?|benefit|member\w*|vip|smart)\b)/i;
const PROMO_KW_RE = /\b(?:di[áa]k\w*|student\w*|h[íi]rlev[eé]l\w*|newsletter|app|kedvezm[eé]ny\w*|akci[óo]\w*)\b/i;
const PROGRAM_PATH_RE = /(?:^|\/)(?:club|klub|loyalty|huseg|hűség|benefit|alzaplus|cashback|genius|vip|smart|newsletter|hirlevel)(?:\/|$|-|_)/i;

function matchesStoreHost(linkHost: string, storeKey: string): boolean {
  if (storeKey.includes(".")) {
    return linkHost === storeKey || linkHost.endsWith(`.${storeKey}`);
  }
  return linkHost === storeKey || linkHost.startsWith(`${storeKey}.`);
}

/** Extract official store loyalty, cashback, and promo programs strictly from the store's own domain. */
export function extractProgramsFromResults(
  results: Array<{ title?: string; link?: string; url?: string; snippet?: string; description?: string }>,
  storeKey: string,
): StoreProgram[] {
  const normalizedStore = storeKey.trim().toLowerCase().replace(/^www\./, "");
  if (!normalizedStore) return [];

  const seenUrls = new Set<string>();
  const seenNames = new Set<string>();
  const out: StoreProgram[] = [];

  for (const r of results) {
    const rawUrl = (r.link ?? r.url ?? "").trim();
    if (!rawUrl) continue;

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;

    const linkHost = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!matchesStoreHost(linkHost, normalizedStore)) continue;

    const title = (r.title ?? "").trim();
    const snippet = (r.snippet ?? r.description ?? "").trim();
    const text = `${title} ${snippet}`;
    const path = parsed.pathname.toLowerCase();

    const isCashback = CASHBACK_KW_RE.test(text);
    const isLoyalty = LOYALTY_KW_RE.test(text) || PROGRAM_PATH_RE.test(path);
    const isPromo = PROMO_KW_RE.test(text);
    if (!isCashback && !isLoyalty && !isPromo) continue;

    const kind: StoreProgram["kind"] = isCashback ? "cashback" : isLoyalty ? "loyalty" : "promo";
    const name = title || parsed.pathname.replace(/^\//, "") || normalizedStore;
    const urlKey = rawUrl.toLowerCase();
    const nameKey = name.toLowerCase();

    if (seenUrls.has(urlKey) || seenNames.has(nameKey)) continue;
    seenUrls.add(urlKey);
    seenNames.add(nameKey);

    out.push({
      name,
      kind,
      description: snippet || title,
      url: rawUrl,
      store: normalizedStore,
    });
  }

  return out;
}

/** Check expiry and minimum spend against the current date and item price. */
export function verifyCoupon(coupon: CouponItem, itemPrice?: number | null, todayIso?: string): CouponItem {
  const today = todayIso ?? new Date().toISOString().slice(0, 10);
  if (coupon.expiresAt && coupon.expiresAt < today) {
    return { ...coupon, active: false, disableReason: "expired" };
  }
  if (coupon.minSpend != null && itemPrice != null && itemPrice > 0 && itemPrice < coupon.minSpend) {
    return { ...coupon, active: false, disableReason: "min_spend_not_met" };
  }
  return { ...coupon, active: true, disableReason: null };
}

type RawOrganic = { title?: string; link?: string; url?: string; snippet?: string; description?: string };

async function readStoreCouponCache(storeKey: string, price?: number | null): Promise<StoreCouponsResult | null> {
  try {
    const db = await getDb();
    const key = createHash("sha256").update(`coupons:${storeKey}`).digest("hex");
    const [hit] = await db.select().from(schema.serpCache).where(eq(schema.serpCache.key, key)).limit(1);
    if (!hit || Date.now() - Date.parse(hit.fetchedAt) >= COUPON_CACHE_MS) return null;
    const cached = hit.response as StoreCouponsResult;
    const coupons = (cached.coupons ?? []).map((c) => verifyCoupon(c, price));
    return {
      store: storeKey,
      coupons,
      activeCoupons: coupons.filter((c) => c.active),
      programs: cached.programs ?? [],
      checkedAt: cached.checkedAt ?? hit.fetchedAt,
    };
  } catch {
    return null;
  }
}

async function writeStoreCouponCache(result: StoreCouponsResult): Promise<void> {
  if (result.coupons.length === 0 && result.programs.length === 0) return;
  try {
    const db = await getDb();
    const key = createHash("sha256").update(`coupons:${result.store}`).digest("hex");
    await db
      .insert(schema.serpCache)
      .values({ key, engine: "coupons", response: result, fetchedAt: result.checkedAt })
      .onConflictDoUpdate({
        target: schema.serpCache.key,
        set: { response: result, fetchedAt: result.checkedAt },
      });
  } catch {
    // Non-fatal: DB may be unavailable in pure unit tests.
  }
}

/** Look up coupons and loyalty programs for a single store, gracefully returning empty results on error. */
export async function lookupStoreCoupons(input: {
  url?: string | null;
  store?: string | null;
  title?: string | null;
  price?: number | null;
}): Promise<StoreCouponsResult | null> {
  const storeKey = normalizeStoreKey(input.url, input.store);
  if (!storeKey) return null;

  const cached = await readStoreCouponCache(storeKey, input.price);
  if (cached) return cached;

  const checkedAt = nowIso();
  const empty: StoreCouponsResult = {
    store: storeKey,
    coupons: [],
    activeCoupons: [],
    programs: [],
    checkedAt,
  };

  try {
    const queries = await planCouponQueries(storeKey, input.title);
    const settled = await Promise.allSettled(
      queries.map((q) => serpCall({ engine: "google", q, num: "8", ...HU })),
    );

    const organicResults: RawOrganic[] = [];
    for (const res of settled) {
      if (res.status !== "fulfilled") continue;
      const rows = Array.isArray(res.value.organic_results) ? (res.value.organic_results as RawOrganic[]) : [];
      organicResults.push(...rows);
    }

    if (organicResults.length === 0) return empty;

    const programs = extractProgramsFromResults(organicResults, storeKey);
    const byCode = new Map<string, CouponItem>();

    for (const r of organicResults) {
      const link = (r.link ?? r.url ?? "").trim();
      const text = [r.title, r.snippet, r.description].filter(Boolean).join(" — ");
      if (!text) continue;
      const sourceHost = normalizeStoreKey(link) || storeKey;
      for (const rawCoupon of extractCouponsFromText(text, sourceHost, link)) {
        const verifiedCoupon = verifyCoupon(rawCoupon, input.price);
        const existing = byCode.get(verifiedCoupon.code);
        if (!existing || (!existing.discountText && verifiedCoupon.discountText)) {
          byCode.set(verifiedCoupon.code, verifiedCoupon);
        }
      }
    }

    const coupons = [...byCode.values()];
    const activeCoupons = coupons.filter((c) => c.active);
    const result = { store: storeKey, coupons, activeCoupons, programs, checkedAt };
    await writeStoreCouponCache(result);
    return result;
  } catch {
    return empty;
  }
}

/** Look up coupons and programs for up to 6 unique stores concurrently. */
export async function lookupCouponsBatch(
  entries: Array<{ url?: string | null; store?: string | null; title?: string | null; price?: number | null }>,
): Promise<Record<string, StoreCouponsResult>> {
  const uniqueEntries = new Map<
    string,
    { url?: string | null; store?: string | null; title?: string | null; price?: number | null }
  >();

  for (const entry of entries) {
    const key = normalizeStoreKey(entry.url, entry.store);
    if (!key || uniqueEntries.has(key)) continue;
    uniqueEntries.set(key, entry);
    if (uniqueEntries.size >= MAX_BATCH_STORES) break;
  }

  const results = await Promise.all([...uniqueEntries.values()].map((entry) => lookupStoreCoupons(entry)));
  const byStore: Record<string, StoreCouponsResult> = {};
  for (const result of results) {
    if (result) byStore[result.store] = result;
  }
  return byStore;
}
