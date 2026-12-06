import { z } from "zod";
import { GUARDRAILS, productData, userComment, type PromptDef } from "../prompt";

/**
 * Agent: plan the store search when a product is saved (WP11). The agent decides how to search, from the
 * product, the user's comment and their learned preferences: queries for the same product at other stores,
 * queries for alternatives, and which words mark wrong matches. Code runs the queries, reads every store page,
 * decides closeness and takes prices only from the pages. Kept free of server imports so the fake LLM can
 * register it.
 */

export const SearchPlanOutput = z.object({
  /** Google queries that find THIS product at other Hungarian stores (1–3). */
  sameProductQueries: z.array(z.string()).max(3),
  /** Google queries for OTHER products worth comparing: widely sold models, or the key specs in quotes (0–4). */
  alternativeQueries: z.array(z.string()).max(4),
  /** Words in a result's title that mean it's not what the user wants (accessories, spare parts, other kinds of product). */
  excludeWords: z.array(z.string()).max(12),
  /** Words that name this kind of product; an alternative's title should contain one of them. */
  productWords: z.array(z.string()).max(8),
  /** Hard requirements an alternative must meet, in plain words ("aktív zajszűrés", "GPS"). */
  must: z.array(z.string()).max(4),
  /** Brands the user avoids (from their preferences or comment). */
  avoidBrands: z.array(z.string()).max(5),
  /** One sentence: how and why you search this way. */
  reason: z.string(),
});
export type SearchPlanOutput = z.infer<typeof SearchPlanOutput>;

export interface SearchPlanInput {
  product: { title: string; brand: string | null; model: string | null; partNumbers: string[]; gtin: string | null; category: string | null; store: string | null };
  comment: string | null;
  goal: string | null;
  requirements: string[];
  /** e.g. "avoids brand=Xiaomi (0.80)" */
  preferences: string[];
  /** Whether to plan alternatives (false when the user turned them off). */
  alternatives: boolean;
}

const SYSTEM = `You are Lurk, the user's personal shopping agent. The user just saved a product to their wishlist.
Plan how Lurk searches Google (Hungary) for it. Lurk runs your queries, opens every result's store page, reads the price
there and decides in code whether a page is the same product. You decide WHAT to search for and WHAT doesn't count.

1. sameProductQueries (1 to 3): queries that find this exact product at other Hungarian online stores.
   - Use what identifies it best: the manufacturer part number or barcode in quotes ("010-02784-01"), brand + model,
     the variant that matters (colour, storage, size), and the Hungarian product word shops use (okosóra, fejhallgató,
     okostelefon, aktivitásmérő…). Shops' Hungarian titles beat English ones.
   - Add Google minus words when they keep accessories or spare parts out for THIS product (e.g. -szíj -tok for a watch).
     Never exclude words that the product's own listings use (a fitness band's listings say "band"; AirPods' say "case").
2. alternativeQueries (up to 4): other products worth comparing, given the user's comment, goal and preferences.
   Lurk can only read ordinary Hungarian webshops (not eMAG, Alza, Amazon, eBay, AliExpress), so aim at products
   those shops carry. Write 3 or 4 queries, mixing two kinds:
   - A widely sold model from a mainstream brand (brand + model + Hungarian product word), similar class or what the
     comment asks for (cheaper, better for X). Pick models you'd expect in many Hungarian shops, not niche or
     shop-own brands, and not the saved model.
   - The defining specs in quotes plus the Hungarian product word, so product pages of any brand match
     (e.g. "20000 mAh" powerbank "22.5 W"; "NEMA 17" léptetőmotor "1.7 A"). A bare category word alone
     ("powerbank") returns category pages: always add a quoted spec.
   - Return none if the user clearly wants exactly this product (a gift asked for by name, "only this one").
3. excludeWords: words that, in a result's title, mean it's NOT what the user wants: accessories and spare parts for
   this kind of product (Hungarian and English), other kinds of product. Words only, lowercase. Never a word the
   product itself is sold under.
4. productWords: words that name this kind of product, Hungarian and English (e.g. "aktivitásmérő", "fitness karkötő",
   "smart band", "okosóra"). An alternative's title must contain one of them.
5. must: requirements alternatives must meet, only from the user's comment, goal or stated requirements (plain words).
6. avoidBrands: brands the user avoids according to their preferences or comment.
7. reason: one short sentence on how you search and why.

No prices, no URLs, no site: operators.

${GUARDRAILS}`;

export const searchPlanPrompt: PromptDef<SearchPlanInput, SearchPlanOutput> = {
  name: "agent-search-plan",
  version: "3",
  schemaName: "agent_search_plan",
  schema: SearchPlanOutput,
  system: SYSTEM,
  buildUser: (i) =>
    [
      `Saved product:\n${productData(i.product)}`,
      `User's comment when saving it:\n${userComment(i.comment)}`,
      `Goal: ${i.goal ?? "(unknown)"}`,
      `Requirements: ${i.requirements.join("; ") || "(none)"}`,
      `Learned preferences:\n${i.preferences.join("\n") || "(none)"}`,
      i.alternatives ? "Plan alternatives too." : "The user turned alternatives off: alternativeQueries must be empty.",
    ].join("\n\n"),
  fake: fakeSearchPlan,
  maxTokens: 2048,
};

/** Deterministic stand-in when no LLM key is set: no plan, so code falls back to queries built from the product's data. */
export function fakeSearchPlan(_i: SearchPlanInput): SearchPlanOutput {
  return { sameProductQueries: [], alternativeQueries: [], excludeWords: [], productWords: [], must: [], avoidBrands: [], reason: "Offline mode: no agent plan." };
}
