import { desc, eq, inArray } from "drizzle-orm";
import { deliveredTotal, huf } from "@lurk/shared";
import { getDb, schema } from "../db";
import { ensureSeeded } from "../seed";
import type { OfferProvider, OfferQuery, OfferWithLatestObservation } from "./types";

type OfferRow = typeof schema.offers.$inferSelect;
type ObsRow = typeof schema.priceObservations.$inferSelect;

function combine(o: OfferRow, obs: ObsRow): OfferWithLatestObservation {
  const price = huf(obs.price);
  const shipping = obs.shipping == null ? null : huf(obs.shipping);
  return {
    id: o.id,
    title: o.title,
    brand: o.brand,
    model: o.model,
    gtin: o.gtin,
    category: o.category,
    capabilities: o.capabilities,
    specs: o.specs,
    retailer: o.retailer,
    url: o.url,
    condition: o.condition,
    source: o.source,
    imageUrl: o.imageUrl,
    notes: o.notes,
    price,
    shipping,
    inStock: obs.inStock,
    observedAt: obs.observedAt,
    observationSource: obs.source,
    total: deliveredTotal(price, shipping),
  };
}

/** Latest observation per offer (append-only table; highest seq wins). */
export async function loadOffers(ids?: string[]): Promise<OfferWithLatestObservation[]> {
  await ensureSeeded();
  const db = await getDb();
  const offers = ids
    ? ids.length
      ? await db.select().from(schema.offers).where(inArray(schema.offers.id, ids)).orderBy(schema.offers.id)
      : []
    : await db.select().from(schema.offers).orderBy(schema.offers.id);
  if (!offers.length) return [];
  const obs = await db
    .select()
    .from(schema.priceObservations)
    .where(inArray(schema.priceObservations.offerId, offers.map((o) => o.id)))
    .orderBy(desc(schema.priceObservations.seq));
  const latest = new Map<string, ObsRow>();
  for (const x of obs) if (!latest.has(x.offerId)) latest.set(x.offerId, x);
  return offers.filter((o) => latest.has(o.id)).map((o) => combine(o, latest.get(o.id)!));
}

const tokens = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9áéíóöőúüű]+/i).filter((t) => t.length > 1));

/**
 * FixtureProvider: searches the seeded catalog (architecture §5.1).
 * Category match, then capability overlap, then text overlap.
 */
export class FixtureProvider implements OfferProvider {
  name = "fixture";

  async search(q: OfferQuery): Promise<OfferWithLatestObservation[]> {
    // Live and captured store pages belong to LiveProvider, never to the fixture catalog.
    const all = (await loadOffers()).filter((o) => o.source !== "live" && o.source !== "captured");
    const cats = q.categories?.length ? q.categories : q.category ? [q.category] : null;
    const caps = new Set(q.capabilities ?? []);
    const text = q.text ? tokens(q.text) : new Set<string>();
    const scored = all
      .filter((o) => !cats || cats.includes(o.category) || (q.gtin && o.gtin === q.gtin))
      .map((o) => {
        const capScore = o.capabilities.filter((c) => caps.has(c)).length;
        const t = tokens(`${o.title} ${o.brand ?? ""} ${o.model ?? ""}`);
        const textScore = [...text].filter((x) => t.has(x)).length;
        const catScore = cats ? cats.length - cats.indexOf(o.category) : 0;
        return { o, score: catScore * 100 + capScore * 10 + textScore };
      });
    scored.sort((a, b) => b.score - a.score || a.o.total.known.amount - b.o.total.known.amount);
    return scored.map((s) => s.o);
  }

  async getOffer(id: string): Promise<OfferWithLatestObservation | null> {
    return (await loadOffers([id]))[0] ?? null;
  }
}

export async function getOfferRow(id: string) {
  const db = await getDb();
  const [row] = await db.select().from(schema.offers).where(eq(schema.offers.id, id)).limit(1);
  return row;
}

export const fixtureProvider = new FixtureProvider();
