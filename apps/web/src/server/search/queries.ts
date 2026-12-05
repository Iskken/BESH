import { productKey } from "../live/identity";
import { SUPPORTED_STORES, supportedStore } from "../live/stores";
import type { SearchSpec } from "./spec";

/**
 * Google queries and result relevance for the product search (WP11). Pure code, no model.
 * For the saved product we search three ways: by its identifiers (part number, barcode: only that exact
 * product's pages carry them), by a precise name (brand, model, storage, colour, product type, minus words
 * for accessories) and by that name on our verified stores only (most relevant stores first). Queries the caller writes get the same
 * accessory exclusions.
 */

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Product types: the word used in queries, and the words that show a page is that type (folded). */
const TYPES: { query: string; match: string[] }[] = [
  { query: "okosóra", match: ["okosora", "smartwatch", "sportora", "ora", "watch", "aktivitasmero", "karora"] },
  { query: "fejhallgató", match: ["fejhallgato", "fulhallgato", "headset", "headphones", "headphone", "earbuds", "airpods", "fules"] },
  { query: "fülhallgató", match: ["fulhallgato", "fejhallgato", "headset", "headphones", "earbuds", "airpods", "fules"] },
  { query: "okostelefon", match: ["okostelefon", "mobiltelefon", "telefon", "smartphone", "iphone", "mobil"] },
  { query: "laptop", match: ["laptop", "notebook", "macbook", "ultrabook"] },
  { query: "tablet", match: ["tablet", "ipad"] },
  { query: "monitor", match: ["monitor", "kijelzo"] },
  { query: "televízió", match: ["televizio", "tv", "televizo"] },
  { query: "egér", match: ["eger", "mouse"] },
  { query: "billentyűzet", match: ["billentyuzet", "keyboard"] },
  { query: "porszívó", match: ["porszivo", "robotporszivo", "vacuum"] },
  { query: "kávéfőző", match: ["kavefozo", "eszpresszo", "kavegep", "coffee"] },
  { query: "konzol", match: ["konzol", "console", "playstation", "xbox", "switch"] },
  { query: "hangszóró", match: ["hangszoro", "hangfal", "speaker", "soundbar"] },
  { query: "fényképezőgép", match: ["fenykepezogep", "kamera", "camera", "objektiv"] },
  { query: "nyomtató", match: ["nyomtato", "printer"] },
  { query: "e-book olvasó", match: ["ebook", "olvaso", "kindle", "ereader", "pocketbook"] },
];

/** Words that mark an accessory or spare part, not the product itself (folded). */
const ACCESSORY = ["szij", "pant", "tok", "tokja", "folia", "uvegfolia", "kijelzovedo", "vedofolia", "vedotok", "toltokabel", "kabel", "adapter", "csereszij", "alkatresz", "strap", "band", "case", "cover", "protector", "charger", "dokkolo", "tarto", "matrica", "skin"];
/** Minus words added to queries (Hungarian shops' own words for the commonest accessories). */
const MINUS = ["szíj", "tok", "fólia", "üvegfólia", "kijelzővédő", "töltőkábel"];

/** The product type of a title or category ("Garmin Venu 3 okosóra" → okosóra), if we know it. */
export function productType(text: string): (typeof TYPES)[number] | null {
  const w = new Set(words(text));
  // The type's own word wins ("fülhallgató" over "fejhallgató"); otherwise any of its words ("iphone").
  return TYPES.find((t) => w.has(fold(t.query).replace(/[^a-z0-9]/g, ""))) ?? TYPES.find((t) => t.match.some((m) => w.has(m))) ?? null;
}

/** Whether a page of this title shows the given product type. */
export function showsType(type: (typeof TYPES)[number], text: string): boolean {
  const w = words(text);
  return w.some((x) => type.match.includes(x) || type.match.some((m) => m.length >= 5 && x.startsWith(m)));
}

/** An accessory page for a product that isn't itself an accessory. */
export function isAccessory(title: string, anchorTitle: string): boolean {
  const anchor = new Set(words(anchorTitle));
  if (ACCESSORY.some((a) => anchor.has(a))) return false;
  return words(title).some((w) => ACCESSORY.includes(w));
}

/** The title's own spelling of a folded word ("venu" → "Venu"). */
function spelled(title: string, folded: string): string {
  return title.split(/[\s,()/]+/).find((w) => fold(w).replace(/[^a-z0-9]/g, "") === folded) ?? folded;
}

const minusFor = (anchorTitle: string) => {
  const own = new Set(words(anchorTitle));
  return MINUS.filter((m) => !own.has(fold(m))).map((m) => `-${m}`).join(" ");
};

/** Add accessory exclusions to a caller's query, unless it already has minus words. */
export function withExclusions(q: string, anchorTitle: string): string {
  if (/(^|\s)-\S/.test(q)) return q;
  return `${q} ${minusFor(anchorTitle)}`.trim();
}

/** Queries for the saved product itself, most precise first. */
export function productQueries(anchor: SearchSpec["anchor"]): string[] {
  const k = productKey({ title: anchor.title, brand: anchor.brand ?? null, model: anchor.model ?? null, gtin: anchor.gtin ?? null });
  // A brand the title doesn't spell ("iphone …" → Apple) is capitalised.
  const brand = anchor.brand?.trim() || (k.brand ? spelled(anchor.title, k.brand).replace(/^[a-z]/, (c) => c.toUpperCase()) : "");
  // Storage is its own word ("256GB"): kept out of the model.
  const family = k.family ? k.family.split(" ").filter((t) => !/^\d+(gb|tb)$/.test(t)).map((t) => spelled(anchor.title, t)).join(" ") || null : null;
  const titleWords = anchor.title.split(/[\s,()/-]+/);
  const color = titleWords.find((w) => COLOR_WORDS.has(fold(w))) ?? "";
  const storage = anchor.title.match(/\b(\d{2,4})\s?(gb|tb)\b/i)?.[0].replace(/\s/g, "") ?? "";
  const type = productType(`${anchor.title} ${anchor.category ?? ""}`);
  const out: string[] = [];

  const ids = [...k.partNumbers.map((p) => p.toUpperCase()), ...(anchor.gtin ? [anchor.gtin.replace(/\D/g, "")] : [])].filter((x) => x.length >= 5).slice(0, 3);
  if (ids.length) out.push(`${ids.map((x) => `"${x}"`).join(" OR ")} ${minusFor(anchor.title)}`);

  const core = family ? `${brand} ${family}` : anchor.title.split(/\s+/).slice(0, 6).join(" ");
  // Hungarian shops' own word for the type ("egér", even for an English "mouse" title).
  const name = [core, storage, color, type?.query].filter(Boolean).join(" ");
  out.push(`${name} ${minusFor(anchor.title)}`.trim());

  // Google allows ~32 words: the name plus the verified stores as one OR group.
  const sites = storesFor(brand).map((s) => `site:${s.host}`);
  const room = Math.max(4, Math.floor((32 - words(core).length - (storage ? 1 : 0)) / 2));
  out.push(`${[core, storage].filter(Boolean).join(" ")} (${sites.slice(0, room).join(" OR ")})`);
  return [...new Set(out)];
}

/** Apple's product names stand in for the brand on many listings. */
const BRAND_OF: Record<string, string> = { iphone: "apple", ipad: "apple", airpods: "apple", macbook: "apple", galaxy: "samsung", pixel: "google" };

/** Verified stores, those known for this brand first (from the store's checked sample page). */
function storesFor(brand: string) {
  const b = BRAND_OF[fold(brand)] ?? fold(brand);
  return [...SUPPORTED_STORES].sort((x, y) => Number(fold(y.sample).includes(b)) - Number(fold(x.sample).includes(b)));
}

const COLOR_WORDS = new Set(["fekete", "black", "feher", "white", "ezust", "silver", "szurke", "grey", "gray", "arany", "gold", "kek", "blue", "zold", "green", "piros", "red", "rozsaszin", "pink", "lila", "purple", "narancs", "orange", "sarga", "yellow", "barna", "brown", "bezs", "beige", "elefantcsont", "ivory", "grafit", "graphite", "burgundi", "burgundy", "titan", "natur", "natural"]);

/** The queries to run: the caller's (with accessory exclusions), or the saved product's own. */
export function buildQueries(spec: SearchSpec): string[] {
  if (spec.queries?.length) return [...new Set(spec.queries.map((q) => withExclusions(q.replace(/\s+/g, " ").trim(), spec.anchor.title)))];
  return productQueries(spec.anchor);
}

/**
 * How well a search result fits the query that found it (and the saved product), before any page is read:
 * the share of the query's words in its title and link, identifiers, verified stores; accessories score low.
 */
export function relevance(r: { url: string; title: string }, query: string, anchor: SearchSpec["anchor"]): number {
  const text = new Set(words(`${r.title} ${r.url}`));
  const qWords = words(query.replace(/(^|\s)-\S+/g, " ").replace(/site:\S+/g, " ")).filter((w) => w.length > 1 && !["ar", "or", "vasarlas"].includes(w));
  let score = qWords.length ? qWords.filter((w) => text.has(w)).length / qWords.length : 0;
  const k = productKey({ title: anchor.title, brand: anchor.brand ?? null, model: anchor.model ?? null, gtin: anchor.gtin ?? null });
  const blob = fold(`${r.title} ${r.url}`);
  if (k.partNumbers.some((p) => blob.includes(p)) || (anchor.gtin && blob.includes(anchor.gtin.replace(/\D/g, "").replace(/^0+/, "")))) score += 1;
  if (supportedStore(r.url)) score += 0.2;
  if (isAccessory(r.title, anchor.title)) score -= 1;
  return score;
}
