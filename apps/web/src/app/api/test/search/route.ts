import { z } from "zod";
import { handle, json, parseBody } from "@/server/api/http";
import { resolveAnchor } from "@/server/test-lab";
import { searchProducts } from "@/server/search/engine";
import { planForProduct } from "@/server/search/discover";
import { productKey } from "@/server/live/identity";
import { currentUserId } from "@/server/user";
import { TIERS } from "@/server/search/spec";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A search takes 1–3 minutes (Google via DataForSEO, then every store page is read); this page is meant for local testing. */
export const maxDuration = 300;

const Body = z
  .object({
    url: z.string().url().nullish(),
    name: z.string().max(200).nullish(),
    /** Your own Google queries. Default: the agent plans them (as when a product is saved). */
    queries: z.array(z.string().trim().min(2).max(120)).max(5).default([]),
    /** Why you want it: the agent reads this, as the comment on a saved product. */
    note: z.string().max(400).nullish(),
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
  .refine((b) => b.url || b.name?.trim(), { message: "Paste a product link or type a product name" });

/** POST /api/test/search — read the link (or take the typed name), then run searchProducts with the chosen settings. */
export const POST = handle(async (req: Request) => {
  const b = await parseBody(req, Body);
  const resolved = await resolveAnchor(b.url ?? null, b.name ?? null);
  const priceFromUser = resolved.anchor.price == null && b.seenPrice != null;
  if (priceFromUser) resolved.anchor.price = b.seenPrice!;
  const must = b.must.split(",").map((m) => m.trim()).filter(Boolean);
  const wantsOthers = b.excludeSameModel || ["generation", "brand", "category"].includes(b.scope);
  // No queries typed: the agent plans them, the same way it does when a product is saved.
  const a = resolved.anchor;
  const plan = b.queries.length
    ? null
    : await planForProduct({
        product: { title: a.title, brand: a.brand, model: a.model, partNumbers: productKey({ title: a.title, brand: a.brand, model: a.model, gtin: a.gtin }).partNumbers, gtin: a.gtin, category: a.category, store: resolved.store || null },
        comment: b.note ?? null,
        goal: null,
        requirements: must,
        userId: await currentUserId(),
        alternatives: wantsOthers,
      });
  const queries = plan ? [...(b.excludeSameModel ? [] : plan.sameProductQueries), ...(wantsOthers ? plan.alternativeQueries : [])].slice(0, 5) : b.queries;
  const run = await searchProducts(
    {
      anchor: resolved.anchor,
      ...(queries.length ? { queries } : {}),
      excludeWords: plan?.excludeWords ?? [],
      productWords: plan?.productWords ?? [],
      // Alternatives only make sense with room beyond the same model.
      scope: b.excludeSameModel && (b.scope === "exact" || b.scope === "variant") ? "category" : b.scope,
      excludeSameModel: b.excludeSameModel,
      variant: { color: b.color },
      must: [...must, ...(plan?.must ?? [])].slice(0, 8),
      brands: plan?.avoidBrands.length ? { exclude: plan.avoidBrands } : {},
      price: b.maxPrice ? { max: b.maxPrice } : {},
      rankBy: b.rankBy,
      limit: 15,
    },
    { deadlineMs: Date.now() + 280_000 },
  );
  return json({ ...resolved, priceFromUser, plan, run }, { req });
});
