import { z } from "zod";
import { handle, json, parseBody } from "@/server/api/http";
import { resolveAnchor } from "@/server/test-lab";
import { searchProducts } from "@/server/search/engine";
import { TIERS } from "@/server/search/spec";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A search takes 1–3 minutes (Google via DataForSEO, then every store page is read); this page is meant for local testing. */
export const maxDuration = 300;

const Body = z
  .object({
    url: z.string().url().nullish(),
    name: z.string().max(200).nullish(),
    /** Google queries, as the agent would choose them. Default: the product's name. */
    queries: z.array(z.string().trim().min(2).max(120)).max(5).default([]),
    scope: z.enum(TIERS).default("exact"),
    /** "Not this model": alternatives only. */
    excludeSameModel: z.boolean().default(false),
    color: z.enum(["must", "prefer", "any"]).default("must"),
    must: z.string().max(400).default(""),
    maxPrice: z.number().int().positive().nullish(),
    /** The price the user saw on their link, when we can't read it (e.g. Amazon, Facebook). */
    seenPrice: z.number().int().positive().nullish(),
    rankBy: z.enum(["cheapest", "closest_match", "best_value"]).default("cheapest"),
  })
  .refine((b) => b.url || b.name?.trim(), { message: "Paste a product link or type a product name" })
  .refine((b) => !b.excludeSameModel || b.queries.length > 0, { message: "For other models, add search queries that name them (e.g. \"Sennheiser Momentum 4 ár\")" });

/** POST /api/test/search — read the link (or take the typed name), then run searchProducts with the chosen settings. */
export const POST = handle(async (req: Request) => {
  const b = await parseBody(req, Body);
  const resolved = await resolveAnchor(b.url ?? null, b.name ?? null);
  const priceFromUser = resolved.anchor.price == null && b.seenPrice != null;
  if (priceFromUser) resolved.anchor.price = b.seenPrice!;
  const run = await searchProducts(
    {
      anchor: resolved.anchor,
      ...(b.queries.length ? { queries: b.queries } : {}),
      // Alternatives only make sense with room beyond the same model.
      scope: b.excludeSameModel && (b.scope === "exact" || b.scope === "variant") ? "category" : b.scope,
      excludeSameModel: b.excludeSameModel,
      variant: { color: b.color },
      must: b.must.split(",").map((m) => m.trim()).filter(Boolean),
      price: b.maxPrice ? { max: b.maxPrice } : {},
      rankBy: b.rankBy,
      limit: 15,
    },
    { deadlineMs: Date.now() + 280_000 },
  );
  return json({ ...resolved, priceFromUser, run }, { req });
});
