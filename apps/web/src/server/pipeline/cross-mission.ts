import { eq, inArray } from "drizzle-orm";
import { huf, isComplete, sub, sumTotals, toCapability, type ConsolidationMoney, type Intent, type Total } from "@lurk/shared";
import { getDb, schema } from "../db";
import { loadOffers } from "../providers/fixture";
import { offerProviderName } from "../providers";
import type { OfferWithLatestObservation } from "../providers/types";
import { runPrompt } from "../llm/run";
import { crossMissionPrompt, type CrossMissionInput, type CrossMissionOutput } from "../llm/prompts/cross-mission";
import { checkHardRequirements } from "./match";
import { latestRecommendations } from "../views";
import type { RankingRecord } from "./mission";
import { newId, nowIso } from "../ids";
import { logEvent } from "../log";

type MissionRow = typeof schema.missions.$inferSelect;

/** In live mode only real store pages are considered; the fixture catalog never mixes in. */
async function catalogForAnalysis(): Promise<OfferWithLatestObservation[]> {
  const all = await loadOffers();
  return offerProviderName() === "live" ? all.filter((o) => o.source === "live" || o.source === "captured") : all;
}
type CaptureRow = typeof schema.captures.$inferSelect;
type ProposedInsight = CrossMissionOutput["insights"][number];

const ACTIVE = new Set(["active", "needs_input"]);
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Product identity for duplicate detection: GTIN, else brand+model, else canonical URL. */
export function identityOf(c: Pick<CaptureRow, "gtin" | "brand" | "model" | "canonicalUrl">): string {
  if (c.gtin) return `gtin:${c.gtin.replace(/\D/g, "").replace(/^0+/, "")}`;
  if (c.brand && c.model) return `bm:${norm(c.brand)}:${norm(c.model)}`;
  return `url:${c.canonicalUrl}`;
}

/** Multi-capability offers proposed for consolidation: bundles and sets (architecture §6.5). */
export function isMultiCapability(o: Pick<OfferWithLatestObservation, "category" | "capabilities">): boolean {
  return o.category === "bundle" || o.category === "tool_set";
}

interface MissionContext {
  mission: MissionRow;
  capture: CaptureRow;
  hard: { key: string; value: string }[];
  needs: string[];
}

async function loadContext(userId: string): Promise<MissionContext[]> {
  const db = await getDb();
  const missions = (await db.select().from(schema.missions).orderBy(schema.missions.createdAt)).filter((m) => ACTIVE.has(m.state) && m.userId === userId);
  if (!missions.length) return [];
  const captures = new Map((await db.select().from(schema.captures)).map((c) => [c.id, c]));
  const reqs = await db.select().from(schema.requirements).where(inArray(schema.requirements.missionId, missions.map((m) => m.id)));
  const recs = await latestRecommendations(missions.map((m) => m.id));
  const offers = new Map((await catalogForAnalysis()).map((o) => [o.id, o]));
  return missions.map((m) => {
    const hard = reqs.filter((r) => r.missionId === m.id && r.hard).map((r) => ({ key: r.key, value: r.value }));
    let needs = hard.map((r) => toCapability(r.key, r.value)).filter((x): x is NonNullable<typeof x> => !!x) as string[];
    if (!needs.length) {
      // No hard requirements: the need is what the saved product does (its use/power tags), if we know it.
      const rk = recs.get(m.id)?.ranking as unknown as RankingRecord | undefined;
      const exactId = rk?.candidates.find((c) => c.exact)?.offerId;
      const exact = exactId ? offers.get(exactId) : undefined;
      needs = exact ? exact.capabilities.filter((c) => c.startsWith("use:")) : [];
    }
    return { mission: m, capture: captures.get(m.captureId)!, hard, needs };
  });
}

/**
 * Code verification (architecture §6.5 step 3). Returns verified=false when the insight can't be trusted.
 * Insights referencing unknown/inactive missions or unknown offers are dropped (null).
 */
export function verifyInsight(
  p: ProposedInsight,
  ctx: Map<string, MissionContext>,
  offers: Map<string, OfferWithLatestObservation>,
): { verified: boolean } | null {
  const ids = [...new Set(p.missionIds)];
  if (ids.length < 2 || ids.some((id) => !ctx.has(id))) return null;
  if (p.offerId && !offers.has(p.offerId)) return null;
  if (p.type === "overlap" || p.type === "duplicate") {
    if (p.offerId) {
      const offer = offers.get(p.offerId)!;
      // The offer must cover EVERY hard requirement of EVERY listed mission, plus each mission's need tags.
      const ok = ids.every((id) => {
        const c = ctx.get(id)!;
        const hardOk = checkHardRequirements(offer, c.hard).fit === "verified";
        const needsOk = c.needs.every((n) => offer.capabilities.includes(n));
        return hardOk && needsOk && (c.hard.length > 0 || c.needs.length > 0);
      });
      return { verified: ok };
    }
    if (p.type === "duplicate") {
      const identities = new Set(ids.map((id) => identityOf(ctx.get(id)!.capture)));
      return { verified: identities.size === 1 };
    }
    return { verified: false };
  }
  return { verified: true };
}

/**
 * Consolidation money (architecture §6.5 step 4), computed in code only.
 * Baseline = the prices the user saved (captured item shipping is not known, so it's excluded,
 * which can only understate the difference). "Potential saving" only after a yes.
 */
export function consolidationMoney(
  answer: "yes" | "no" | null,
  missionPrices: { title: string; price: number | null }[],
  bundle: Total,
): ConsolidationMoney {
  const missing: string[] = [];
  const parts: Total[] = missionPrices.map((m) => {
    if (m.price == null) {
      missing.push(`price of ${m.title}`);
      return { known: huf(0), missing: [`price of ${m.title}`] };
    }
    return { known: huf(m.price), missing: [] };
  });
  const missionsTotal = sumTotals(parts);
  bundle.missing.forEach((x) => missing.push(`bundle ${x}`));
  const complete = isComplete(missionsTotal) && isComplete(bundle);
  return {
    label: answer === "yes" ? "Potential saving" : "Alternative cost difference",
    missionsTotal,
    bundleTotal: bundle,
    difference: complete ? sub(missionsTotal.known, bundle.known) : null,
    missing,
  };
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * Run cross-mission analysis over active missions; replaces open, unanswered insights.
 * Triggered after any recommendation is written and on demand from the insights panel.
 */
/** Cross-mission analysis for one user (insights never mix two people's wishlists). */
export async function runCrossMission(userId: string): Promise<{ created: number }> {
  const contexts = await loadContext(userId);
  if (contexts.length < 2) return { created: 0 };
  const offers = new Map((await catalogForAnalysis()).map((o) => [o.id, o]));
  const recs = await latestRecommendations(contexts.map((c) => c.mission.id));
  const bundles = [...offers.values()].filter(isMultiCapability);

  const input: CrossMissionInput = {
    missions: contexts.map((c) => {
      const rk = recs.get(c.mission.id)?.ranking as unknown as RankingRecord | undefined;
      return {
        missionId: c.mission.id,
        title: c.capture.title,
        goal: (c.mission.intent as Intent | null)?.goal ?? c.capture.title,
        needs: c.needs,
        hardRequirements: c.hard.map((h) => `${h.key}:${h.value}`),
        identity: identityOf(c.capture),
        capturePriceKnown: c.capture.price != null,
        topCandidates: (rk?.candidates ?? [])
          .filter((x) => x.fit !== "unsuitable")
          .slice(0, 3)
          .map((x) => ({ offerId: x.offerId, capabilities: offers.get(x.offerId)?.capabilities ?? [] })),
      };
    }),
    bundles: bundles.map((b) => ({ offerId: b.id, title: b.title, category: b.category, capabilities: b.capabilities })),
  };
  const allowedOffers = new Set([...input.bundles.map((b) => b.offerId), ...input.missions.flatMap((m) => m.topCandidates.map((t) => t.offerId))]);
  const allowedMissions = new Set(input.missions.map((m) => m.missionId));
  const r = await runPrompt(crossMissionPrompt, input, {
    fallback: () => ({ insights: [] }),
    postCheck: (o) => {
      for (const i of o.insights) {
        if (i.offerId && !allowedOffers.has(i.offerId)) return `unknown offer ${i.offerId}`;
        const bad = i.missionIds.find((id) => !allowedMissions.has(id));
        if (bad) return `unknown mission ${bad}`;
      }
      return null;
    },
  });

  const ctx = new Map(contexts.map((c) => [c.mission.id, c]));
  const db = await getDb();
  const existing = await db.select().from(schema.insights).where(eq(schema.insights.userId, userId));
  // Keep insights the user acted on; replace open, unanswered ones.
  const kept = existing.filter((i) => i.status !== "open" || i.answer != null);
  let created = 0;
  await db.transaction(async (tx) => {
    for (const old of existing) if (!kept.includes(old)) await tx.delete(schema.insights).where(eq(schema.insights.id, old.id));
    for (const p of r.output.insights) {
      const v = verifyInsight(p, ctx, offers);
      if (!v) continue;
      const ids = [...new Set(p.missionIds)];
      if (kept.some((k) => k.type === p.type && k.offerId === p.offerId && sameSet(k.missionIds, ids))) continue;
      await tx.insert(schema.insights)
        .values({
          id: newId("ins"),
          userId,
          type: p.type,
          missionIds: ids,
          offerId: p.offerId,
          rationale: p.rationale,
          assumption: p.assumption,
          confirmQuestion: p.confirmQuestion,
          verified: v.verified,
          status: "open",
          answer: null,
          createdAt: nowIso(),
        });
      created++;
    }
  });
  logEvent("cross_mission.done", { proposed: r.output.insights.length, created, fallbackUsed: r.fallbackUsed });
  return { created };
}
