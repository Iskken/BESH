import { productKey } from "../live/identity";
import { SUPPORTED_STORES, supportedStore } from "../live/stores";
import type { SearchSpec } from "./spec";

/**
 * Queries and result relevance for the product search (WP11). The agent plans the queries and decides which
 * words mark a wrong match (agent-search-plan); this file only applies them. When there's no plan (the agent
 * failed), `fallbackQueries` searches the product by its identifiers, its name and on our verified stores.
 */

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
/** Whole-word (or whole-phrase) match after folding: "szíj" matches "Szíj Garmin…", not "szíjjal". */
const hasPhrase = (text: string, phrase: string) => {
  const t = ` ${words(text).join(" ")} `;
  const p = words(phrase).join(" ");
  return p.length > 0 && t.includes(` ${p} `);
};

/** A title the agent's exclude words rule out (unless the saved product's own title has that word). */
export function isExcluded(title: string, anchorTitle: string, excludeWords: string[]): boolean {
  return excludeWords.some((w) => hasPhrase(title, w) && !hasPhrase(anchorTitle, w));
}

/** Whether a title or page names this kind of product (the agent's product words); true when there are none. */
export function looksLike(text: string, productWords: string[]): boolean {
  if (!productWords.length) return true;
  const t = words(text).join(" ");
  // Word starts count too: "aktivitásmérő" matches "aktivitásmérők", "okosóra" matches "okosórák".
  return productWords.some((w) => {
    const p = words(w).join(" ");
    return p.length > 0 && (` ${t}`.includes(` ${p}`));
  });
}

/** The title's own spelling of a folded word ("venu" → "Venu"). */
function spelled(title: string, folded: string): string {
  return title.split(/[\s,()/]+/).find((w) => fold(w).replace(/[^a-z0-9]/g, "") === folded) ?? folded;
}

/** Without an agent plan: the product's identifiers, its name, and its name on our verified stores. */
export function fallbackQueries(anchor: SearchSpec["anchor"]): string[] {
  const k = productKey({ title: anchor.title, brand: anchor.brand ?? null, model: anchor.model ?? null, gtin: anchor.gtin ?? null });
  const brand = anchor.brand?.trim() || (k.brand ? spelled(anchor.title, k.brand).replace(/^[a-z]/, (c) => c.toUpperCase()) : "");
  const family = k.family ? k.family.split(" ").map((t) => spelled(anchor.title, t)).join(" ") : null;
  const core = family ? `${brand} ${family}`.trim() : anchor.title.split(/\s+/).slice(0, 6).join(" ");
  const storage = k.storage?.toUpperCase() ?? "";
  const out: string[] = [];
  const ids = [...k.partNumbers.map((p) => p.toUpperCase()), ...(anchor.gtin ? [anchor.gtin.replace(/\D/g, "")] : [])].filter((x) => x.length >= 5).slice(0, 3);
  if (ids.length) out.push(ids.map((x) => `"${x}"`).join(" OR "));
  out.push([core, storage].filter(Boolean).join(" "));
  // Google reads ~32 words: the name plus verified stores (those known for this brand first) as one OR group.
  const b = k.brand ?? "";
  const stores = [...SUPPORTED_STORES].sort((x, y) => Number(fold(y.sample).includes(b)) - Number(fold(x.sample).includes(b)));
  const room = Math.max(4, Math.floor((32 - words(core).length - (storage ? 1 : 0)) / 2));
  out.push(`${[core, storage].filter(Boolean).join(" ")} (${stores.slice(0, room).map((s) => `site:${s.host}`).join(" OR ")})`);
  return [...new Set(out)];
}

/** The queries to run: the caller's (the agent's), or the fallback for the saved product. */
export function buildQueries(spec: SearchSpec): string[] {
  if (spec.queries?.length) return [...new Set(spec.queries.map((q) => q.replace(/\s+/g, " ").trim()))];
  return fallbackQueries(spec.anchor);
}

/**
 * How well a search result fits the query that found it, before any page is read: the share of the query's
 * words in its title and link, the saved product's identifiers, verified stores; excluded titles score low.
 */
export function relevance(r: { url: string; title: string }, query: string, spec: Pick<SearchSpec, "anchor" | "excludeWords">): number {
  const { anchor } = spec;
  const text = new Set(words(`${r.title} ${r.url}`));
  const qWords = words(query.replace(/(^|\s)-\S+/g, " ").replace(/site:\S+/g, " ")).filter((w) => w.length > 1 && w !== "or");
  let score = qWords.length ? qWords.filter((w) => text.has(w)).length / qWords.length : 0;
  const k = productKey({ title: anchor.title, brand: anchor.brand ?? null, model: anchor.model ?? null, gtin: anchor.gtin ?? null });
  const blob = fold(`${r.title} ${r.url}`);
  if (k.partNumbers.some((p) => blob.includes(p)) || (anchor.gtin && blob.includes(anchor.gtin.replace(/\D/g, "").replace(/^0+/, "")))) score += 1;
  if (supportedStore(r.url)) score += 0.2;
  if (isExcluded(r.title, anchor.title, spec.excludeWords)) score -= 1;
  return score;
}
