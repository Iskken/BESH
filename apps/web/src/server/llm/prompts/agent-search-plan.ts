import { z } from "zod";
import { GUARDRAILS, productData, userComment, type PromptDef } from "../prompt";

/**
 * Agent: choose which alternatives to look for when a product is saved (WP11). The agent only writes Google
 * queries and rules; code runs the search, reads every store page and decides closeness. Kept free of server
 * imports so the fake LLM can register it.
 */

export const SearchPlanOutput = z.object({
  /** Google queries for OTHER products worth comparing, each naming a specific model. Empty = no alternatives. */
  queries: z.array(z.string()).max(3),
  /** Hard requirements an alternative must meet, in plain words ("aktív zajszűrés", "GPS"). */
  must: z.array(z.string()).max(4),
  /** Brands the user avoids (from their preferences or comment). */
  avoidBrands: z.array(z.string()).max(5),
  /** One sentence: why these alternatives. */
  reason: z.string(),
});
export type SearchPlanOutput = z.infer<typeof SearchPlanOutput>;

export interface SearchPlanInput {
  product: { title: string; brand: string | null; category: string | null };
  comment: string | null;
  goal: string | null;
  requirements: string[];
  /** e.g. "avoids brand=Xiaomi (0.80)" */
  preferences: string[];
}

const SYSTEM = `You are Lurk, the user's personal shopping agent. The user just saved a product to their wishlist.
Lurk will look for the same product at other Hungarian stores by itself. Your job: decide which ALTERNATIVE products are worth
comparing, and write the Google queries (Hungary) that find them in online stores.

Rules for queries:
- Each query names ONE specific product: brand + model (+ storage/size if it matters) + a Hungarian product word,
  e.g. "Sennheiser Momentum 4 fejhallgató", "Samsung Galaxy S26 256GB okostelefon", "Garmin Forerunner 265 okosóra".
  Generic category queries ("zajszűrős fejhallgató") return category pages, not products: never write them.
- Pick real models you know that compete with the saved one (similar class and price), or a cheaper sibling / previous
  generation if the user cares about price. Never the saved model itself.
- At most 3 queries. No prices, no URLs, no site: operators.
- If the user clearly wants exactly this product (e.g. "only this one", a gift they asked for by name), return no queries.

must: requirements alternatives must meet, only from the user's comment, goal or stated requirements (plain words).
avoidBrands: brands the user avoids according to their preferences or comment.
reason: one short sentence on why these alternatives.

${GUARDRAILS}`;

export const searchPlanPrompt: PromptDef<SearchPlanInput, SearchPlanOutput> = {
  name: "agent-search-plan",
  version: "1",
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
    ].join("\n\n"),
  fake: fakeSearchPlan,
  maxTokens: 2048,
};

/** Deterministic stand-in when no LLM key is set: no alternatives, only the same product is searched. */
export function fakeSearchPlan(_i: SearchPlanInput): SearchPlanOutput {
  return { queries: [], must: [], avoidBrands: [], reason: "Offline mode: only the same product is searched." };
}
