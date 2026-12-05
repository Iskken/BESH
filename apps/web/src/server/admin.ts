import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { HttpError } from "./api/http";
import { latestRecommendations } from "./views";
import type { RankingRecord } from "./pipeline/mission";
import { runMission } from "./pipeline/mission";
import { notifyPriceDrop, priceDropBaseline } from "./notify";
import { newId, nowIso } from "./ids";

/**
 * Admin "simulate price change": appends a `simulated` observation (shipping and stock copied from
 * the latest one) and returns the active missions that reference the offer, with their price-drop
 * baselines taken BEFORE the change.
 */
export async function simulatePrice(offerId: string, newPrice: number) {
  const db = await getDb();
  const [offer] = await db.select().from(schema.offers).where(eq(schema.offers.id, offerId)).limit(1);
  if (!offer) throw new HttpError(404, "not_found", "Offer not found");
  const [latest] = await db.select().from(schema.priceObservations).where(eq(schema.priceObservations.offerId, offerId)).orderBy(desc(schema.priceObservations.seq)).limit(1);
  const [top] = await db.select().from(schema.priceObservations).orderBy(desc(schema.priceObservations.seq)).limit(1);
  const maxSeq = top?.seq ?? 0;

  const missions = (await db.select().from(schema.missions)).filter((m) => m.state === "active" || m.state === "needs_input");
  const recs = await latestRecommendations(missions.map((m) => m.id));
  const affected = [];
  for (const m of missions) {
    const rk = recs.get(m.id)?.ranking as unknown as RankingRecord | undefined;
    if (rk?.candidates.some((c) => c.offerId === offerId) || recs.get(m.id)?.primaryOfferId === offerId) {
      affected.push({ missionId: m.id, revision: m.revision, baseline: await priceDropBaseline(m.id) });
    }
  }

  const observation = {
    id: newId("obs"),
    offerId,
    price: newPrice,
    shipping: latest?.shipping ?? null,
    inStock: latest?.inStock ?? null,
    observedAt: nowIso(),
    source: "simulated" as const,
    seq: maxSeq + 1,
  };
  await db.insert(schema.priceObservations).values(observation);
  return { observation, affected };
}

/** Re-run the affected missions, then apply the price-drop rule (≥10% vs the pre-change baseline). */
export async function rerunAfterPriceChange(affected: { missionId: string; revision: number; baseline: number | null }[]): Promise<void> {
  for (const a of affected) {
    await runMission(a.missionId, a.revision);
    await notifyPriceDrop(a.missionId, a.baseline);
  }
}
