import { desc, eq, inArray } from "drizzle-orm";
import { currentUserId } from "./user";
import {
  huf,
  needsConfirmation,
  sumKnown,
  sumTotals,
  type CandidateView,
  type CaptureView,
  type Intent,
  type MissionDetail,
  type MissionSummary,
  type MoneyHeadline,
  type OfferView,
  type RecommendationView,
  type RequirementView,
  type Total,
} from "@lurk/shared";
import { getDb, schema } from "./db";
import { loadOffers } from "./providers/fixture";
import type { OfferWithLatestObservation } from "./providers/types";
import type { RankingRecord } from "./pipeline/mission";

type MissionRow = typeof schema.missions.$inferSelect;
type CaptureRow = typeof schema.captures.$inferSelect;
type RecRow = typeof schema.recommendations.$inferSelect;

export function toCaptureView(c: CaptureRow): CaptureView {
  return {
    id: c.id,
    url: c.url,
    title: c.title,
    brand: c.brand,
    model: c.model,
    gtin: c.gtin,
    imageUrl: c.imageUrl,
    price: c.price == null ? null : huf(c.price),
    details: c.details ?? null,
    rawComment: c.rawComment,
    createdAt: c.createdAt,
  };
}

export function toOfferView(o: OfferWithLatestObservation): OfferView {
  return {
    id: o.id,
    title: o.title,
    brand: o.brand,
    model: o.model,
    category: o.category,
    capabilities: o.capabilities,
    specs: o.specs,
    retailer: o.retailer,
    url: o.url,
    condition: o.condition,
    source: o.source,
    price: o.price,
    shipping: o.shipping,
    inStock: o.inStock,
    observedAt: o.observedAt,
    observationSource: o.observationSource,
    total: o.total,
    notes: o.notes,
  };
}

export function toRecommendationView(r: RecRow): RecommendationView {
  return {
    id: r.id,
    type: r.type,
    missionRevision: r.missionRevision,
    primaryOfferId: r.primaryOfferId,
    exactOfferIds: r.exactOfferIds,
    alternativeOfferIds: r.alternativeOfferIds,
    headline: r.headline,
    rationale: r.rationale,
    assumptions: r.assumptions,
    coolOffUntil: r.coolOffUntil,
    fallbackUsed: r.fallbackUsed,
    createdAt: r.createdAt,
  };
}

export async function latestRecommendations(missionIds: string[]): Promise<Map<string, RecRow>> {
  const out = new Map<string, RecRow>();
  if (!missionIds.length) return out;
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.recommendations)
    .where(inArray(schema.recommendations.missionId, missionIds))
    .orderBy(desc(schema.recommendations.createdAt));
  for (const r of rows) if (!out.has(r.missionId)) out.set(r.missionId, r);
  return out;
}

function ranking(rec: RecRow | undefined): RankingRecord | null {
  return rec ? (rec.ranking as unknown as RankingRecord) : null;
}

/** Best known total: the recommended offer, else the cheapest suitable exact match. */
function bestTotal(rec: RecRow | undefined, offers: Map<string, OfferWithLatestObservation>): Total | null {
  if (!rec) return null;
  if (rec.primaryOfferId) return offers.get(rec.primaryOfferId)?.total ?? null;
  const r = ranking(rec);
  const exact = (r?.candidates ?? []).filter((c) => c.exact && c.fit !== "unsuitable").map((c) => offers.get(c.offerId)).filter(Boolean) as OfferWithLatestObservation[];
  exact.sort((a, b) => a.total.known.amount - b.total.known.amount);
  return exact[0]?.total ?? null;
}

function summary(m: MissionRow, c: CaptureRow, rec: RecRow | undefined, offers: Map<string, OfferWithLatestObservation>): MissionSummary {
  const ids = rec ? [rec.primaryOfferId, ...rec.exactOfferIds, ...rec.alternativeOfferIds].filter(Boolean) : [];
  return {
    id: m.id,
    state: m.state,
    researchStatus: m.researchStatus,
    revision: m.revision,
    resolution: m.resolution,
    capture: toCaptureView(c),
    goal: (m.intent as Intent | null)?.goal ?? null,
    recommendationType: rec?.type ?? null,
    bestTotal: bestTotal(rec, offers),
    hasPlaceholderOffers: ids.some((id) => offers.get(id as string)?.source === "placeholder"),
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

async function offersById(): Promise<Map<string, OfferWithLatestObservation>> {
  return new Map((await loadOffers()).map((o) => [o.id, o]));
}

/**
 * Money headline (architecture §6.7), over active missions (active + needs_input).
 * Merged missions (accepted consolidation) count once, via the bundle.
 */
export function moneyHeadline(missions: MissionRow[], captures: Map<string, CaptureRow>, recs: Map<string, RecRow>, offers: Map<string, OfferWithLatestObservation>): MoneyHeadline {
  const active = missions.filter((m) => m.state === "active" || m.state === "needs_input");
  const planned = sumKnown(active.map((m) => {
    const p = captures.get(m.captureId)?.price;
    return p == null ? null : huf(p);
  }));
  const recommendedTotals: Total[] = [];
  const countedConsolidationOffers = new Set<string>();
  let recommendedMissionCount = 0;
  const onHoldPrices: (ReturnType<typeof huf> | null)[] = [];
  for (const m of active) {
    const rec = recs.get(m.id);
    if (!rec) continue;
    if (rec.type === "wait") {
      const p = captures.get(m.captureId)?.price;
      onHoldPrices.push(p == null ? null : huf(p));
      continue;
    }
    if ((rec.type === "buy" || rec.type === "substitute" || rec.type === "consolidate") && rec.primaryOfferId) {
      if (rec.type === "consolidate") {
        if (countedConsolidationOffers.has(rec.primaryOfferId)) {
          recommendedMissionCount++;
          continue;
        }
        countedConsolidationOffers.add(rec.primaryOfferId);
      }
      const o = offers.get(rec.primaryOfferId);
      if (o) {
        recommendedTotals.push(o.total);
        recommendedMissionCount++;
      }
    }
  }
  const onHold = sumKnown(onHoldPrices);
  return {
    planned: planned.total,
    plannedUnknownCount: planned.unknownCount,
    recommended: sumTotals(recommendedTotals),
    recommendedMissionCount,
    onHold: onHold.total,
    onHoldUnknownCount: onHold.unknownCount,
  };
}

export async function listMissions(state?: string): Promise<{ missions: MissionSummary[]; headline: MoneyHeadline }> {
  const db = await getDb();
  const all = await db.select().from(schema.missions).where(eq(schema.missions.userId, await currentUserId())).orderBy(desc(schema.missions.createdAt));
  const captures = new Map((await db.select().from(schema.captures)).map((c) => [c.id, c]));
  const recs = await latestRecommendations(all.map((m) => m.id));
  const offers = await offersById();
  const filtered = state ? all.filter((m) => m.state === state) : all;
  return {
    missions: filtered.map((m) => summary(m, captures.get(m.captureId)!, recs.get(m.id), offers)),
    headline: moneyHeadline(all, captures, recs, offers),
  };
}

export async function getMissionSummary(id: string): Promise<MissionSummary | null> {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, id)).limit(1);
  if (!m) return null;
  const [c] = await db.select().from(schema.captures).where(eq(schema.captures.id, m.captureId)).limit(1);
  return summary(m, c, (await latestRecommendations([id])).get(id), await offersById());
}

export async function getMissionDetail(id: string): Promise<MissionDetail | null> {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, id)).limit(1);
  if (!m) return null;
  const [c] = await db.select().from(schema.captures).where(eq(schema.captures.id, m.captureId)).limit(1);
  const rec = (await latestRecommendations([id])).get(id);
  const offers = await offersById();
  const reqs = await db.select().from(schema.requirements).where(eq(schema.requirements.missionId, id));
  const fb = await db.select().from(schema.feedback).where(eq(schema.feedback.missionId, id)).orderBy(desc(schema.feedback.createdAt));
  const rk = ranking(rec);
  const candidates: CandidateView[] = (rk?.candidates ?? [])
    .map((cand) => {
      const o = offers.get(cand.offerId);
      if (!o) return null;
      return {
        ...toOfferView(o),
        exact: cand.exact,
        fit: cand.fit === "unsuitable" ? "unverified" : cand.fit,
        unsuitable: cand.fit === "unsuitable",
        failedRequirements: cand.failed,
        unverifiedRequirements: cand.unverified,
        softFit: cand.softFit,
        tradeoffs: cand.tradeoffs,
        unknowns: cand.unknowns,
      } as CandidateView;
    })
    .filter((x): x is CandidateView => !!x);
  const requirements: RequirementView[] = reqs.map((r) => ({
    id: r.id,
    key: r.key,
    value: r.value,
    hard: r.hard,
    source: r.source,
    confidence: r.confidence,
    needsConfirmation: needsConfirmation(r),
  }));
  const s = summary(m, c, rec, offers);
  const intent = (m.intent as Intent | null) ?? null;
  return {
    mission: { ...s, intent, alternativesOptIn: m.alternativesOptIn },
    capture: toCaptureView(c),
    intent,
    requirements,
    recommendation: rec ? toRecommendationView(rec) : null,
    exactOffers: candidates.filter((x) => x.exact),
    alternatives: candidates.filter((x) => !x.exact),
    feedback: fb.map((f) => ({ id: f.id, action: f.action, payload: f.payload, createdAt: f.createdAt })),
  };
}
