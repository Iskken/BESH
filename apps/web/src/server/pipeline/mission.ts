import { onResearchDone } from "../agent/instant";
import { and, eq } from "drizzle-orm";
import { huf, needsConfirmation, toCapability, type Intent, type RecommendationType } from "@lurk/shared";
import { getDb, schema } from "../db";
import { interpretIntent } from "./intent";
import { classifyCandidates, guessCategory, relatedCategories, type Classified, type HardRequirement } from "./match";
import { COOL_OFF_DAYS, decide, isBlockingQuestion, type Decision } from "./decision";
import { loadOffers } from "../providers/fixture";
import { currentProvider } from "../providers";
import type { OfferProvider, OfferWithLatestObservation } from "../providers/types";
import { runPrompt } from "../llm/run";
import { rankCandidatesPrompt, type RankOutput } from "../llm/prompts/rank-candidates";
import { checkExplanation, explainRecommendationPrompt, templateExplanation, type ExplainInput } from "../llm/prompts/explain-recommendation";
import { newId, nowIso } from "../ids";
import { logEvent } from "../log";
import { runAfterRecommendation } from "./hooks";

type MissionRow = typeof schema.missions.$inferSelect;
type CaptureRow = typeof schema.captures.$inferSelect;
type RequirementRow = typeof schema.requirements.$inferSelect;

export const MAX_RANKED = 15;

export interface CandidateRecord {
  offerId: string;
  exact: boolean;
  fit: Classified["fit"];
  unverified: string[];
  failed: string[];
  softFit: number | null;
  tradeoffs: string[];
  unknowns: string[];
}

export interface RankingRecord {
  candidates: CandidateRecord[];
  category: string | null;
  searchedCategories: string[] | null;
  decisionRow: number;
}

async function loadMission(id: string): Promise<MissionRow | undefined> {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, id)).limit(1);
  return m;
}

/** Revision guard: the mission still has revision r and isn't paused/done. */
export async function stillCurrent(missionId: string, revision: number): Promise<boolean> {
  const m = await loadMission(missionId);
  return !!m && m.revision === revision && m.state !== "paused" && m.state !== "done";
}

export function requirementTag(r: { key: string; value: string }): string {
  return toCapability(r.key, r.value) ?? `${r.key}:${r.value}`;
}

async function writeRequirementsFromIntent(missionId: string, intent: Intent) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.delete(schema.requirements).where(eq(schema.requirements.missionId, missionId));
    for (const r of intent.requirements) {
      await tx.insert(schema.requirements).values({ id: newId("req"), missionId, key: r.key, value: r.value, hard: r.hard, source: r.source, confidence: r.confidence });
    }
  });
}

async function missionFeedback(missionId: string) {
  const db = await getDb();
  return db.select().from(schema.feedback).where(eq(schema.feedback.missionId, missionId));
}

/** An accepted, verified consolidation insight that includes this mission (decision row 4). */
async function acceptedMerge(missionId: string): Promise<{ insightId: string; offerId: string | null } | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.insights)
    .where(and(eq(schema.insights.status, "accepted"), eq(schema.insights.verified, true)));
  const hit = rows.find((i) => (i.type === "overlap" || i.type === "duplicate") && i.missionIds.includes(missionId) && i.offerId);
  return hit ? { insightId: hit.id, offerId: hit.offerId } : null;
}

async function research(
  provider: OfferProvider,
  missionId: string,
  capture: CaptureRow,
  requirements: RequirementRow[],
  rejected: Set<string>,
): Promise<{ exact: Classified[]; alternatives: Classified[]; category: string | null; searched: string[] | null }> {
  const identity = { url: capture.url, canonicalUrl: capture.canonicalUrl, brand: capture.brand, model: capture.model, gtin: capture.gtin };
  const hard: HardRequirement[] = requirements.filter((r) => r.hard).map((r) => ({ key: r.key, value: r.value }));
  const tags = requirements.map(requirementTag);
  const text = [capture.title, capture.brand, capture.model].filter(Boolean).join(" ");

  // Exact matches can live in any category; find them first to learn the product's category.
  const everything = await provider.search({ gtin: capture.gtin, text, missionId });
  const exactProbe = classifyCandidates(identity, everything, []).exact;
  const category = exactProbe[0]?.offer.category ?? guessCategory(capture.title);
  const searched = relatedCategories(category, tags);
  const found = await provider.search({ categories: searched ?? undefined, capabilities: tags, text, missionId });
  const byId = new Map<string, OfferWithLatestObservation>();
  for (const o of [...exactProbe.map((c) => c.offer), ...found]) byId.set(o.id, o);
  const { exact, alternatives } = classifyCandidates(identity, [...byId.values()], hard, rejected);
  return { exact, alternatives, category, searched };
}

async function rank(intent: Intent, requirements: RequirementRow[], original: { title: string; capabilities: string[] }, alternatives: Classified[]) {
  const pool = alternatives.slice(0, MAX_RANKED);
  if (!pool.length) return { ranked: new Map<string, RankOutput["ranked"][number]>(), ordered: alternatives, fallbackUsed: false };
  const ids = new Set(pool.map((c) => c.offer.id));
  const r = await runPrompt(
    rankCandidatesPrompt,
    {
      goal: intent.goal,
      intentType: intent.intentType,
      priceConcern: intent.priceConcern,
      requirements: requirements.map((x) => ({ tag: requirementTag(x), hard: x.hard, source: x.source })),
      original,
      offers: pool.map((c) => ({
        id: c.offer.id,
        title: c.offer.title,
        category: c.offer.category,
        capabilities: c.offer.capabilities,
        specs: c.offer.specs,
        fit: c.fit,
        unverifiedRequirements: c.unverified,
        total: c.offer.total,
      })),
    },
    {
      // Ranking fallback: order by total cost (empty ranking → stable price order below).
      fallback: () => ({ ranked: [] }),
      postCheck: (o) => {
        const bad = o.ranked.find((x) => !ids.has(x.offerId));
        return bad ? `unknown offer id ${bad.offerId}` : null;
      },
    },
  );
  const ranked = new Map(r.output.ranked.map((x) => [x.offerId, x]));
  const score = (c: Classified) => ranked.get(c.offer.id)?.softFit ?? -1;
  // LLM orders by soft fit; ties (and anything unranked) are broken by total cost.
  const ordered = [...alternatives].sort((a, b) => score(b) - score(a) || a.offer.total.known.amount - b.offer.total.known.amount);
  return { ranked, ordered, fallbackUsed: r.fallbackUsed };
}

/**
 * Mission pipeline (architecture §6.2). Safe to call fire-and-forget.
 * Every write is guarded by the revision it started with.
 */
export async function runMission(missionId: string, revision: number, provider: OfferProvider = currentProvider()): Promise<void> {
  const db = await getDb();
  const mission = await loadMission(missionId);
  if (!mission || mission.revision !== revision || mission.state === "paused" || mission.state === "done") return;
  const [capture] = await db.select().from(schema.captures).where(eq(schema.captures.id, mission.captureId)).limit(1);
  if (!capture) return;
  const fallbackUsed: string[] = [];

  try {
    await db.update(schema.missions).set({ researchStatus: "researching", updatedAt: nowIso() }).where(eq(schema.missions.id, missionId));

    // 1. Intent (only when none exists for this mission's current comment).
    let intent = mission.intent as Intent | null;
    if (!intent) {
      const r = await interpretIntent(capture);
      if (r.fallbackUsed) fallbackUsed.push("intent");
      if (!(await stillCurrent(missionId, revision))) return;
      intent = r.intent;
      await db.update(schema.missions).set({ intent, intentRevision: revision }).where(eq(schema.missions.id, missionId));
      await writeRequirementsFromIntent(missionId, intent);
    }
    const requirements = await db.select().from(schema.requirements).where(eq(schema.requirements.missionId, missionId));

    // 2. Feedback-derived inputs.
    const fb = await missionFeedback(missionId);
    const rejected = new Set(fb.filter((f) => f.action === "reject_offer").map((f) => (f.payload as { offerId?: string })?.offerId).filter((x): x is string => !!x));
    const notInterested = fb.some((f) => f.action === "not_interested");
    const blocking = isBlockingQuestion(intent);
    const coolOff = intent.intentType === "exploratory" && intent.urgency === "none";

    // 3. Research (skipped for cool-off and "not interested"). An open question doesn't skip it: the decision is
    //    still "clarify", but the page shows what the stores have next to the question (otherwise results the
    //    background search already found never reach the user).
    let exact: Classified[] = [];
    let alternatives: Classified[] = [];
    let category: string | null = null;
    let searched: string[] | null = null;
    let ranked = new Map<string, RankOutput["ranked"][number]>();
    if (!coolOff && !notInterested) {
      const r = await research(provider, missionId, capture, requirements, rejected);
      ({ exact, category, searched } = r);
      const original = { title: capture.title, capabilities: exact[0]?.offer.capabilities ?? [] };
      const rk = await rank(intent, requirements, original, r.alternatives);
      if (rk.fallbackUsed) fallbackUsed.push("ranking");
      ranked = rk.ranked;
      alternatives = rk.ordered;
      if (!(await stillCurrent(missionId, revision))) return;
    }

    // 4. Decision table (code).
    const mergedByAcceptedInsight = await acceptedMerge(missionId);
    const decision: Decision = decide({
      blockingQuestion: blocking,
      intentType: intent.intentType,
      urgency: intent.urgency,
      mode: intent.mode,
      priceConcern: intent.priceConcern,
      userNotInterested: notInterested,
      mergedByAcceptedInsight,
      // "Any X would do" is an explicit opt-in to alternatives.
      alternativesOptIn: mission.alternativesOptIn || intent.intentType === "flexible_need",
      originalPrice: capture.price == null ? null : huf(capture.price),
      exact,
      alternatives,
    });

    // 5. Explanation (LLM, may cite only the offers passed in).
    const ref = (c: Classified) => ({
      id: c.offer.id,
      title: c.offer.title,
      capabilities: c.offer.capabilities,
      fit: c.fit,
      tradeoffs: ranked.get(c.offer.id)?.tradeoffs ?? [],
    });
    const all = [...exact, ...alternatives];
    const primary = all.find((c) => c.offer.id === decision.primaryOfferId) ?? null;
    let primaryRef = primary ? ref(primary) : null;
    if (!primaryRef && decision.primaryOfferId) {
      // Consolidation offer may be outside this mission's candidates.
      const o = (await loadOffers([decision.primaryOfferId]))[0];
      if (o) primaryRef = { id: o.id, title: o.title, capabilities: o.capabilities, fit: "verified", tradeoffs: [] };
    }
    const others = [...exact.slice(0, 2), ...alternatives.slice(0, 3)].filter((c) => c.offer.id !== decision.primaryOfferId).map(ref);
    const explainInput: ExplainInput = {
      goal: intent.goal,
      intentType: intent.intentType,
      comment: capture.rawComment,
      requirements: requirements.map((x) => ({ tag: requirementTag(x), hard: x.hard, source: x.source })),
      decision: { type: decision.type, reason: decision.reason },
      original: { title: capture.title },
      primary: primaryRef,
      others,
      clarifyingQuestion: intent.clarifyingQuestion,
      coolOffDays: decision.coolOffUntil ? COOL_OFF_DAYS : null,
    };
    const allowed = new Set([...(primaryRef ? [primaryRef.id] : []), ...others.map((o) => o.id)]);
    const catalogIds = (await db.select({ id: schema.offers.id }).from(schema.offers)).map((o) => o.id);
    const ex = await runPrompt(explainRecommendationPrompt, explainInput, {
      fallback: () => templateExplanation(explainInput),
      postCheck: (o) => checkExplanation(o, allowed, catalogIds),
    });
    if (ex.fallbackUsed) fallbackUsed.push("explanation");

    // 6. Revision guard, then write.
    if (!(await stillCurrent(missionId, revision))) {
      logEvent("mission.discard_stale", { missionId, revision });
      return;
    }
    const ranking: RankingRecord = {
      candidates: [...exact, ...alternatives].map((c) => ({
        offerId: c.offer.id,
        exact: c.exact,
        fit: c.fit,
        unverified: c.unverified,
        failed: c.failed,
        softFit: ranked.get(c.offer.id)?.softFit ?? null,
        tradeoffs: ranked.get(c.offer.id)?.tradeoffs ?? [],
        unknowns: ranked.get(c.offer.id)?.unknowns ?? [],
      })),
      category,
      searchedCategories: searched,
      decisionRow: decision.row,
    };
    const assumptions = [...new Set([...intent.assumptions, ...ex.output.assumptions])];
    const recId = newId("rec");
    const type: RecommendationType = decision.type;
    await db.transaction(async (tx) => {
      await tx.insert(schema.recommendations)
        .values({
          id: recId,
          missionId,
          missionRevision: revision,
          type,
          primaryOfferId: decision.primaryOfferId,
          exactOfferIds: exact.map((c) => c.offer.id),
          alternativeOfferIds: alternatives.map((c) => c.offer.id),
          headline: ex.output.headline,
          rationale: ex.output.explanation,
          assumptions,
          ranking: ranking as unknown as Record<string, unknown>,
          fallbackUsed,
          coolOffUntil: decision.coolOffUntil,
          createdAt: nowIso(),
        });
      await tx.update(schema.missions)
        .set({
          researchStatus: "ready",
          state: type === "clarify" ? "needs_input" : "active",
          updatedAt: nowIso(),
        })
        .where(eq(schema.missions.id, missionId));
    });
    logEvent("mission.recommendation", { missionId, revision, type, row: decision.row, fallbackUsed });
    await runAfterRecommendation(missionId, recId);
    // Tell the user what the search found (once per item; nothing if it found nothing yet).
    await onResearchDone(missionId);
  } catch (e) {
    logEvent("mission.failed", { missionId, error: (e as Error).message });
    if (await stillCurrent(missionId, revision)) {
      await db.update(schema.missions).set({ researchStatus: "failed", updatedAt: nowIso() }).where(eq(schema.missions.id, missionId));
    }
  }
}

export { needsConfirmation };
