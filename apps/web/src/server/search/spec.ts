import { z } from "zod";

/**
 * The product search contract (WP11). The agent calls it through the `search_products` tool: it decides
 * WHAT to search for (`queries`) and by which rules; code runs the queries, reads every store page and
 * returns the offers it could confirm.
 */

/** How far from the saved product results may go, narrowest first. */
export const TIERS = ["exact", "variant", "generation", "brand", "category"] as const;
export type Tier = (typeof TIERS)[number];
export const tierRank = (t: Tier) => TIERS.indexOf(t);

export const SearchSpec = z.object({
  anchor: z.object({
    title: z.string().min(2).max(300),
    brand: z.string().max(100).nullish(),
    model: z.string().max(100).nullish(),
    gtin: z.string().max(32).nullish(),
    category: z.string().max(200).nullish(),
    /** Integer HUF the user saw, if known. */
    price: z.number().int().positive().nullish(),
    url: z.string().url().nullish(),
  }),
  /**
   * Google queries (Hungary) chosen by the caller, e.g. "Garmin Venu 3 ár" or, for alternatives,
   * "Sennheiser Momentum 4 ár". Default: the product's own name.
   */
  queries: z.array(z.string().trim().min(2).max(120)).min(1).max(5).optional(),
  /** Widest closeness allowed: exact < variant < generation < brand < category. */
  scope: z.enum(TIERS).default("exact"),
  /** Variant attributes: "must" match the saved product, "prefer" to, or "any". */
  variant: z.object({ color: z.enum(["must", "prefer", "any"]).default("must") }).default({ color: "must" }),
  /** Words in a title that mean a wrong match (accessories, spare parts…), chosen by the agent for this product. */
  excludeWords: z.array(z.string().max(60)).max(20).default([]),
  /** Words naming this kind of product (agent's choice); other models must show one of them. Empty = no check. */
  productWords: z.array(z.string().max(60)).max(12).default([]),
  /** "Not this model": only alternatives; the saved product's own model (any variant) is left out. */
  excludeSameModel: z.boolean().default(false),
  brands: z.object({ include: z.array(z.string()).optional(), exclude: z.array(z.string()).optional() }).default({}),
  /** Generations back/forward allowed when scope ≥ generation. */
  generation: z.object({ older: z.number().int().min(0).max(3).default(1), newer: z.boolean().default(true) }).default({ older: 1, newer: true }),
  /** Hard requirements in plain words, e.g. "active noise cancelling", "works with iPhone". */
  must: z.array(z.string().max(120)).max(8).default([]),
  /** Nice-to-haves, used for ranking. */
  prefer: z.array(z.string().max(120)).max(8).default([]),
  price: z.object({ max: z.number().int().positive().optional(), maxVsAnchor: z.number().min(0.1).max(2).optional() }).default({}),
  inStockOnly: z.boolean().default(false),
  rankBy: z.enum(["cheapest", "closest_match", "best_value"]).default("closest_match"),
  limit: z.number().int().min(1).max(20).default(10),
});
export type SearchSpec = z.infer<typeof SearchSpec>;
export type SearchSpecInput = z.input<typeof SearchSpec>;

export type RequirementCheck = "yes" | "no" | "unknown";

export interface SearchResult {
  url: string;
  store: string;
  title: string;
  brand: string | null;
  tier: Tier;
  /** From the store's own page; null when the page couldn't be read (then `verified` is false). */
  price: number | null;
  shipping: number | null;
  inStock: boolean | null;
  /** Product photo from the store page (when it could be read). */
  imageUrl: string | null;
  verified: boolean;
  /** False for "close matches": found and checked, but outside the requested closeness (shown after the matches). */
  inScope: boolean;
  /** Each `must` requirement: "yes" when the store page's product title states it, otherwise "unknown". */
  must: Record<string, RequirementCheck>;
  prefer: Record<string, RequirementCheck>;
  reasons: string[];
  unknowns: string[];
}

export interface SearchRun {
  results: SearchResult[];
  /** What the search did, for debugging and cost tracking. */
  stats: {
    searchQueries: string[];
    candidates: number;
    verified: number;
    dropped: Record<string, number>;
    /** Every dropped candidate and why, for debugging. */
    droppedItems: { url: string; title: string; why: string }[];
    ms: number;
  };
}

/** A page proposed by a finder; code reads it before anything is shown. `tier` is the finder's claim, which code may only widen. */
export interface Candidate {
  url: string;
  store: string;
  title: string;
  brand: string | null;
  tier: Tier;
  must: { requirement: string; value: RequirementCheck }[];
  prefer: { requirement: string; value: RequirementCheck }[];
  reason: string;
  /** "search": a raw search result; like "name_match", it counts only as a readable product page. */
  origin?: "model" | "store_list" | "name_match" | "search";
}

export interface FindResult {
  candidates: Candidate[];
  /** Queries that were run. */
  queries: string[];
  /** URLs the candidates came from (search results); anything else is dropped as uncited. */
  cited: string[];
}
