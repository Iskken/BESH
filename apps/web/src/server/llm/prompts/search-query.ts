import { z } from "zod";
import { GUARDRAILS, productData, type PromptDef } from "../prompt";
import { productKey } from "../../live/identity";

/**
 * Turns a messy product title into a Google Shopping query (WP10). The LLM only produces the query
 * string: never prices or URLs. Code validates it and falls back to a deterministic query.
 */
export const SearchQueryOutput = z.object({
  query: z
    .string()
    .min(3)
    .max(80)
    .refine((q) => !/https?:|www\.|\.hu\b|\.com\b/i.test(q), "no URLs")
    .refine((q) => !/\b\d[\d\s.,]*\s?(ft|huf|eur|€|\$)/i.test(q), "no prices"),
});
export type SearchQueryOutput = z.infer<typeof SearchQueryOutput>;

export interface SearchQueryInput {
  title: string;
  brand: string | null;
  model: string | null;
  category: string | null;
}

const WATCH = /watch|óra|ora\b|smartwatch|okosóra|fitness tracker|aktivitásmérő/i;
/** Hungarian category nouns kept in the query when the title has one (they anchor Google Shopping HU). */
const NOUNS = ["okosóra", "fülhallgató", "fejhallgató", "okostelefon", "mobiltelefon", "telefon", "laptop", "notebook", "tablet", "monitor", "televízió", "porszívó", "kávéfőző", "konzol", "hangszóró", "fényképezőgép", "nyomtató"];

/** "Garmin Venu 3 okosóra - Fekete (010-02784-01)" → "Garmin Venu 3 okosóra". */
export function deterministicQuery(i: SearchQueryInput): string {
  const k = productKey({ title: i.title, brand: i.brand, model: i.model, gtin: null });
  const brand = i.brand?.trim() || (k.brand ? k.brand[0].toUpperCase() + k.brand.slice(1) : "");
  // Keep the title's own casing ("Venu 3S", not "venu 3s").
  const fold = (w: string) => w.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  const words = i.title.split(/\s+/);
  const family = k.family?.split(" ").map((t) => words.find((w) => fold(w) === t) ?? t).join(" ");
  const base = family ? `${brand} ${family}` : words.slice(0, 6).join(" ");
  // Google Shopping HU returns unrelated items for bare model names; a category noun anchors it.
  const lower = i.title.toLowerCase();
  const own = NOUNS.find((n) => lower.includes(n));
  const noun = own ? ` ${own}` : WATCH.test(`${i.title} ${i.category ?? ""}`) ? " okosóra" : "";
  return `${base}${noun}`.replace(/\s+/g, " ").trim().slice(0, 80);
}

const SYSTEM = `You write one Google Shopping search query for Hungary that finds the same product at other stores.
Use the brand and the model name, plus the Hungarian category noun (e.g. "okosóra" for a smartwatch).
Leave out colours, sizes, shop names, marketing words and part numbers. Keep it under 8 words.
Return only the query. Never include prices, URLs or store names.
${GUARDRAILS}`;

export const searchQueryPrompt: PromptDef<SearchQueryInput, SearchQueryOutput> = {
  name: "search-query",
  version: "1",
  schemaName: "search_query",
  schema: SearchQueryOutput,
  system: SYSTEM,
  buildUser: (i) => `Saved product:\n${productData(i)}`,
  fake: (i) => ({ query: deterministicQuery(i) }),
  maxTokens: 100,
};
