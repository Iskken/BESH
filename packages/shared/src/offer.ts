import { z } from "zod";
import { CATEGORIES } from "./capabilities";

export const OFFER_SOURCES = ["manual_snapshot", "simulated", "placeholder", "live", "captured"] as const;
export type OfferSource = (typeof OFFER_SOURCES)[number];

/** One offer in data/fixtures/offers.json (architecture §5.3). */
export const FixtureOffer = z.object({
  id: z.string(),
  title: z.string(),
  brand: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  gtin: z.string().nullable().optional(),
  category: z.enum(CATEGORIES),
  capabilities: z.array(z.string()),
  specs: z.record(z.string(), z.unknown()).default({}),
  retailer: z.string(),
  url: z.string(),
  condition: z.string().default("new"),
  price: z.number().int(),
  shipping: z.number().int().nullable().optional(),
  inStock: z.boolean().nullable().optional(),
  observedAt: z.string(),
  notes: z.string().optional(),
  // Real offers.json may omit this; it defaults to manual_snapshot.
  source: z.enum(OFFER_SOURCES).default("manual_snapshot"),
  imageUrl: z.string().nullable().optional(),
});
export type FixtureOffer = z.infer<typeof FixtureOffer>;

export const FixtureCatalog = z.object({
  collectedAt: z.string(),
  collectedBy: z.string(),
  offers: z.array(FixtureOffer),
});
export type FixtureCatalog = z.infer<typeof FixtureCatalog>;
