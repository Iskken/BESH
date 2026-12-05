import { desc, eq } from "drizzle-orm";
import type { InsightFeedbackInput, InsightView } from "@lurk/shared";
import { getDb, schema } from "./db";
import { HttpError } from "./api/http";
import { loadOffers } from "./providers/fixture";
import { toOfferView } from "./views";
import { consolidationMoney } from "./pipeline/cross-mission";
import { newId, nowIso } from "./ids";
import { currentUserId } from "./user";

type InsightRow = typeof schema.insights.$inferSelect;

async function toView(i: InsightRow): Promise<InsightView> {
  const db = await getDb();
  const missions = await db.select().from(schema.missions);
  const captures = new Map((await db.select().from(schema.captures)).map((c) => [c.id, c]));
  const caps = i.missionIds.map((id) => {
    const m = missions.find((x) => x.id === id);
    return m ? captures.get(m.captureId) : undefined;
  });
  const offer = i.offerId ? (await loadOffers([i.offerId]))[0] ?? null : null;
  const consolidation = (i.type === "overlap" || i.type === "duplicate") && offer;
  return {
    id: i.id,
    type: i.type,
    missionIds: i.missionIds,
    missionTitles: caps.map((c) => c?.title ?? "(removed)"),
    offer: offer ? toOfferView(offer) : null,
    rationale: i.rationale,
    assumption: i.assumption,
    confirmQuestion: i.confirmQuestion,
    verified: i.verified,
    status: i.status,
    answer: i.answer,
    money: consolidation ? consolidationMoney(i.answer, caps.map((c) => ({ title: c?.title ?? "item", price: c?.price ?? null })), offer.total) : null,
    createdAt: i.createdAt,
  };
}

/** GET /api/insights — verified and open only (plus accepted, so the plan stays visible). */
export async function listInsights(opts: { includeAccepted?: boolean } = {}): Promise<InsightView[]> {
  const db = await getDb();
  const rows = await db.select().from(schema.insights).where(eq(schema.insights.userId, await currentUserId())).orderBy(desc(schema.insights.createdAt));
  const active = new Set((await db.select().from(schema.missions)).filter((m) => m.state !== "done").map((m) => m.id));
  const shown = rows
    .filter((i) => i.verified && (i.status === "open" || (opts.includeAccepted && i.status === "accepted")))
    .filter((i) => i.missionIds.filter((id) => active.has(id)).length >= 2);
  return Promise.all(shown.map(toView));
}

/**
 * POST /api/insights/:id/feedback. Accepting a verified overlap merges the missions (decision row 4):
 * they're re-run and get a `consolidate` recommendation. Returns missions to re-run.
 */
export async function insightFeedback(id: string, f: InsightFeedbackInput): Promise<{ insight: InsightView; rerun: { missionId: string; revision: number }[] }> {
  const db = await getDb();
  const [i] = await db.select().from(schema.insights).where(eq(schema.insights.id, id)).limit(1);
  if (!i) throw new HttpError(404, "not_found", "Insight not found");
  const rerun: { missionId: string; revision: number }[] = [];
  const record = async (action: string, payload: object) => {
    for (const missionId of i.missionIds) {
      await db.insert(schema.feedback).values({ id: newId("fb"), userId: i.userId, missionId, insightId: id, action: `insight_${action}`, payload, createdAt: nowIso() });
    }
  };
  if (f.action === "answer") {
    if (!f.answer) throw new HttpError(400, "answer_required", "answer must be yes or no");
    await db.update(schema.insights).set({ answer: f.answer }).where(eq(schema.insights.id, id));
    await record("answer", { answer: f.answer });
  } else if (f.action === "dismiss") {
    await db.update(schema.insights).set({ status: "dismissed" }).where(eq(schema.insights.id, id));
    await record("dismiss", {});
  } else {
    if (!i.verified) throw new HttpError(409, "unverified", "Only verified insights can be accepted");
    if (i.status !== "open") throw new HttpError(409, "not_open", "Insight is not open");
    await db.update(schema.insights).set({ status: "accepted" }).where(eq(schema.insights.id, id));
    await record("accept", {});
    if (i.offerId && (i.type === "overlap" || i.type === "duplicate")) {
      for (const missionId of i.missionIds) {
        const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
        if (!m || m.state === "paused" || m.state === "done") continue;
        const revision = m.revision + 1;
        await db.update(schema.missions).set({ revision, researchStatus: "researching", state: m.state === "needs_input" ? "active" : m.state, updatedAt: nowIso() }).where(eq(schema.missions.id, missionId));
        rerun.push({ missionId, revision });
      }
    }
  }
  const [updated] = await db.select().from(schema.insights).where(eq(schema.insights.id, id)).limit(1);
  return { insight: await toView(updated), rerun };
}
