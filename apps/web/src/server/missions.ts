import { and, eq } from "drizzle-orm";
import type { Intent, MissionActionInput, MissionFeedbackInput, MissionPatch } from "@lurk/shared";
import { getDb, schema } from "./db";
import { HttpError } from "./api/http";
import { newId, nowIso } from "./ids";

type MissionRow = typeof schema.missions.$inferSelect;

/** What the caller must do after a mutation: re-run the pipeline at `revision`, or nothing. */
export interface Mutation {
  missionId: string;
  rerun: number | null;
}

async function load(id: string): Promise<MissionRow> {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, id)).limit(1);
  if (!m) throw new HttpError(404, "not_found", "Mission not found");
  return m;
}

async function bump(m: MissionRow, extra: Partial<MissionRow> = {}): Promise<number> {
  const revision = m.revision + 1;
  const db = await getDb();
  await db
    .update(schema.missions)
    .set({
      ...extra,
      revision,
      state: extra.state ?? (m.state === "needs_input" ? "active" : m.state),
      researchStatus: "researching",
      updatedAt: nowIso(),
    })
    .where(eq(schema.missions.id, m.id));
  return revision;
}

async function recordFeedback(missionId: string, action: string, payload: unknown, extra: { recommendationId?: string | null; insightId?: string | null } = {}) {
  const db = await getDb();
  const [m] = await db.select({ userId: schema.missions.userId }).from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
  await db
    .insert(schema.feedback)
    .values({ id: newId("fb"), userId: m?.userId, missionId, action, payload: payload as object, recommendationId: extra.recommendationId ?? null, insightId: extra.insightId ?? null, createdAt: nowIso() });
}

function assertOpen(m: MissionRow) {
  if (m.state === "done") throw new HttpError(409, "mission_closed", "This mission is closed");
}

/**
 * PATCH /api/missions/:id — bumps revision and re-runs the pipeline; 409 on a stale revision.
 * A new comment re-interprets the intent. Edited requirements are kept as-is (changed ones become
 * `user_corrected`) and the intent is not re-interpreted, so corrections are never overwritten.
 */
export async function patchMission(id: string, p: MissionPatch): Promise<Mutation> {
  const db = await getDb();
  const m = await load(id);
  assertOpen(m);
  if (p.revision !== m.revision) throw new HttpError(409, "stale_revision", `Mission is at revision ${m.revision}`);

  const commentChanged = p.comment !== undefined && (p.comment?.trim() || null) !== ((await getCaptureComment(m)) ?? null);
  if (commentChanged) {
    await db.update(schema.captures).set({ rawComment: p.comment?.trim() || null }).where(eq(schema.captures.id, m.captureId));
    const revision = await bump(m, { intent: null, intentRevision: null });
    await recordFeedback(id, "edit_comment", { revision });
    return { missionId: id, rerun: revision };
  }

  let intent = m.intent as Intent | null;
  if (p.mode && intent) intent = { ...intent, mode: p.mode };

  if (p.requirements) {
    const existing = await db.select().from(schema.requirements).where(eq(schema.requirements.missionId, id));
    await db.transaction(async (tx) => {
      await tx.delete(schema.requirements).where(eq(schema.requirements.missionId, id));
      for (const r of p.requirements!) {
        const key = r.key.trim().toLowerCase();
        const value = r.value.trim();
        const same = r.confirmed ? undefined : existing.find((e) => e.key === key && e.value === value && e.hard === r.hard);
        await tx.insert(schema.requirements)
          .values({
            id: newId("req"),
            missionId: id,
            key,
            value,
            hard: r.hard,
            source: same ? same.source : "user_corrected",
            confidence: same ? same.confidence : 1,
          });
      }
    });
  }
  const revision = await bump(m, { intent, intentRevision: intent ? m.revision + 1 : null });
  await recordFeedback(id, "edit_requirements", { revision, mode: p.mode ?? null, requirements: p.requirements ?? null });
  return { missionId: id, rerun: revision };
}

async function getCaptureComment(m: MissionRow): Promise<string | null> {
  const db = await getDb();
  const [c] = await db.select().from(schema.captures).where(eq(schema.captures.id, m.captureId)).limit(1);
  return c?.rawComment ?? null;
}

/** POST /api/missions/:id/actions */
export async function missionAction(id: string, a: MissionActionInput): Promise<Mutation> {
  const db = await getDb();
  const m = await load(id);
  switch (a.action) {
    case "pause":
      assertOpen(m);
      await db.update(schema.missions).set({ state: "paused", updatedAt: nowIso() }).where(eq(schema.missions.id, id));
      await recordFeedback(id, "pause", {});
      return { missionId: id, rerun: null };
    case "resume": {
      if (m.state !== "paused") throw new HttpError(409, "not_paused", "Mission is not paused");
      const revision = await bump(m, { state: "active" });
      await recordFeedback(id, "resume", {});
      return { missionId: id, rerun: revision };
    }
    case "recheck":
      if (m.state === "paused" || m.state === "done") throw new HttpError(409, "not_active", "Resume the mission before rechecking");
      await db.update(schema.missions).set({ researchStatus: "researching", updatedAt: nowIso() }).where(eq(schema.missions.id, id));
      await recordFeedback(id, "recheck", {});
      return { missionId: id, rerun: m.revision };
    case "close":
      await db
        .update(schema.missions)
        .set({ state: "done", resolution: a.resolution ?? "not_needed", paidAmount: a.paidAmount ?? null, updatedAt: nowIso() })
        .where(eq(schema.missions.id, id));
      await recordFeedback(id, "close", { resolution: a.resolution ?? "not_needed", paidAmount: a.paidAmount ?? null });
      return { missionId: id, rerun: null };
  }
}

/** POST /api/missions/:id/feedback */
export async function missionFeedback(id: string, f: MissionFeedbackInput): Promise<Mutation> {
  const db = await getDb();
  const m = await load(id);
  assertOpen(m);
  const rec = (await db.select().from(schema.recommendations).where(eq(schema.recommendations.missionId, id))).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const recId = rec?.id ?? null;
  switch (f.action) {
    case "accept_offer": {
      if (!f.offerId) throw new HttpError(400, "offer_required", "offerId is required");
      await recordFeedback(id, "accept_offer", { offerId: f.offerId }, { recommendationId: recId });
      return { missionId: id, rerun: null };
    }
    case "reject_offer": {
      if (!f.offerId) throw new HttpError(400, "offer_required", "offerId is required");
      await recordFeedback(id, "reject_offer", { offerId: f.offerId, reason: f.reason ?? null }, { recommendationId: recId });
      return { missionId: id, rerun: await bump(m) };
    }
    case "answer_question": {
      const answer = f.answer?.trim();
      if (!answer) throw new HttpError(400, "answer_required", "answer is required");
      const question = (m.intent as Intent | null)?.clarifyingQuestion ?? "your question";
      const comment = (await getCaptureComment(m)) ?? "";
      const updated = `${comment}${comment ? "\n" : ""}(Answer to "${question}": ${answer})`;
      await db.update(schema.captures).set({ rawComment: updated }).where(eq(schema.captures.id, m.captureId));
      await recordFeedback(id, "answer_question", { question, answer }, { recommendationId: recId });
      return { missionId: id, rerun: await bump(m, { intent: null, intentRevision: null }) };
    }
    case "not_interested":
      await recordFeedback(id, "not_interested", { reason: f.reason ?? null }, { recommendationId: recId });
      return { missionId: id, rerun: await bump(m) };
    case "confirm_same_product": {
      // "Likely the same product, confirm?" → the user's confirmation makes it an exact match.
      if (!f.offerId) throw new HttpError(400, "offer_required", "offerId is required");
      const where = and(eq(schema.trackedOffers.missionId, id), eq(schema.trackedOffers.offerId, f.offerId));
      const [t] = await db.select().from(schema.trackedOffers).where(where).limit(1);
      if (!t || t.role === "original") throw new HttpError(404, "not_tracked", "That store isn't tracked for this mission");
      await db.update(schema.trackedOffers).set({ role: "exact", matchConfidence: "user_confirmed" }).where(where);
      await recordFeedback(id, "confirm_same_product", { offerId: f.offerId, was: t.matchConfidence }, { recommendationId: recId });
      return { missionId: id, rerun: await bump(m) };
    }
    case "opt_in_alternatives":
      await recordFeedback(id, "opt_in_alternatives", {}, { recommendationId: recId });
      return { missionId: id, rerun: await bump(m, { alternativesOptIn: true }) };
  }
}
