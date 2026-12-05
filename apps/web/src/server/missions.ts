import { eq } from "drizzle-orm";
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

function load(id: string): MissionRow {
  const m = getDb().select().from(schema.missions).where(eq(schema.missions.id, id)).get();
  if (!m) throw new HttpError(404, "not_found", "Mission not found");
  return m;
}

function bump(m: MissionRow, extra: Partial<MissionRow> = {}): number {
  const revision = m.revision + 1;
  getDb()
    .update(schema.missions)
    .set({
      ...extra,
      revision,
      state: extra.state ?? (m.state === "needs_input" ? "active" : m.state),
      researchStatus: "researching",
      updatedAt: nowIso(),
    })
    .where(eq(schema.missions.id, m.id))
    .run();
  return revision;
}

function recordFeedback(missionId: string, action: string, payload: unknown, extra: { recommendationId?: string | null; insightId?: string | null } = {}) {
  getDb()
    .insert(schema.feedback)
    .values({ id: newId("fb"), missionId, action, payload: payload as object, recommendationId: extra.recommendationId ?? null, insightId: extra.insightId ?? null, createdAt: nowIso() })
    .run();
}

function assertOpen(m: MissionRow) {
  if (m.state === "done") throw new HttpError(409, "mission_closed", "This mission is closed");
}

/**
 * PATCH /api/missions/:id — bumps revision and re-runs the pipeline; 409 on a stale revision.
 * A new comment re-interprets the intent. Edited requirements are kept as-is (changed ones become
 * `user_corrected`) and the intent is not re-interpreted, so corrections are never overwritten.
 */
export function patchMission(id: string, p: MissionPatch): Mutation {
  const db = getDb();
  const m = load(id);
  assertOpen(m);
  if (p.revision !== m.revision) throw new HttpError(409, "stale_revision", `Mission is at revision ${m.revision}`);

  const commentChanged = p.comment !== undefined && (p.comment?.trim() || null) !== (getCaptureComment(m) ?? null);
  if (commentChanged) {
    db.update(schema.captures).set({ rawComment: p.comment?.trim() || null }).where(eq(schema.captures.id, m.captureId)).run();
    const revision = bump(m, { intent: null, intentRevision: null });
    recordFeedback(id, "edit_comment", { revision });
    return { missionId: id, rerun: revision };
  }

  let intent = m.intent as Intent | null;
  if (p.mode && intent) intent = { ...intent, mode: p.mode };

  if (p.requirements) {
    const existing = db.select().from(schema.requirements).where(eq(schema.requirements.missionId, id)).all();
    db.transaction((tx) => {
      tx.delete(schema.requirements).where(eq(schema.requirements.missionId, id)).run();
      for (const r of p.requirements!) {
        const key = r.key.trim().toLowerCase();
        const value = r.value.trim();
        const same = r.confirmed ? undefined : existing.find((e) => e.key === key && e.value === value && e.hard === r.hard);
        tx.insert(schema.requirements)
          .values({
            id: newId("req"),
            missionId: id,
            key,
            value,
            hard: r.hard,
            source: same ? same.source : "user_corrected",
            confidence: same ? same.confidence : 1,
          })
          .run();
      }
    });
  }
  const revision = bump(m, { intent, intentRevision: intent ? m.revision + 1 : null });
  recordFeedback(id, "edit_requirements", { revision, mode: p.mode ?? null, requirements: p.requirements ?? null });
  return { missionId: id, rerun: revision };
}

function getCaptureComment(m: MissionRow): string | null {
  return getDb().select().from(schema.captures).where(eq(schema.captures.id, m.captureId)).get()?.rawComment ?? null;
}

/** POST /api/missions/:id/actions */
export function missionAction(id: string, a: MissionActionInput): Mutation {
  const db = getDb();
  const m = load(id);
  switch (a.action) {
    case "pause":
      assertOpen(m);
      db.update(schema.missions).set({ state: "paused", updatedAt: nowIso() }).where(eq(schema.missions.id, id)).run();
      recordFeedback(id, "pause", {});
      return { missionId: id, rerun: null };
    case "resume": {
      if (m.state !== "paused") throw new HttpError(409, "not_paused", "Mission is not paused");
      const revision = bump(m, { state: "active" });
      recordFeedback(id, "resume", {});
      return { missionId: id, rerun: revision };
    }
    case "recheck":
      if (m.state === "paused" || m.state === "done") throw new HttpError(409, "not_active", "Resume the mission before rechecking");
      db.update(schema.missions).set({ researchStatus: "researching", updatedAt: nowIso() }).where(eq(schema.missions.id, id)).run();
      recordFeedback(id, "recheck", {});
      return { missionId: id, rerun: m.revision };
    case "close":
      db.update(schema.missions)
        .set({ state: "done", resolution: a.resolution ?? "not_needed", paidAmount: a.paidAmount ?? null, updatedAt: nowIso() })
        .where(eq(schema.missions.id, id))
        .run();
      recordFeedback(id, "close", { resolution: a.resolution ?? "not_needed", paidAmount: a.paidAmount ?? null });
      return { missionId: id, rerun: null };
  }
}

/** POST /api/missions/:id/feedback */
export function missionFeedback(id: string, f: MissionFeedbackInput): Mutation {
  const db = getDb();
  const m = load(id);
  assertOpen(m);
  const rec = db.select().from(schema.recommendations).where(eq(schema.recommendations.missionId, id)).all().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const recId = rec?.id ?? null;
  switch (f.action) {
    case "accept_offer": {
      if (!f.offerId) throw new HttpError(400, "offer_required", "offerId is required");
      recordFeedback(id, "accept_offer", { offerId: f.offerId }, { recommendationId: recId });
      return { missionId: id, rerun: null };
    }
    case "reject_offer": {
      if (!f.offerId) throw new HttpError(400, "offer_required", "offerId is required");
      recordFeedback(id, "reject_offer", { offerId: f.offerId, reason: f.reason ?? null }, { recommendationId: recId });
      return { missionId: id, rerun: bump(m) };
    }
    case "answer_question": {
      const answer = f.answer?.trim();
      if (!answer) throw new HttpError(400, "answer_required", "answer is required");
      const question = (m.intent as Intent | null)?.clarifyingQuestion ?? "your question";
      const comment = getCaptureComment(m) ?? "";
      const updated = `${comment}${comment ? "\n" : ""}(Answer to "${question}": ${answer})`;
      db.update(schema.captures).set({ rawComment: updated }).where(eq(schema.captures.id, m.captureId)).run();
      recordFeedback(id, "answer_question", { question, answer }, { recommendationId: recId });
      return { missionId: id, rerun: bump(m, { intent: null, intentRevision: null }) };
    }
    case "not_interested":
      recordFeedback(id, "not_interested", { reason: f.reason ?? null }, { recommendationId: recId });
      return { missionId: id, rerun: bump(m) };
    case "opt_in_alternatives":
      recordFeedback(id, "opt_in_alternatives", {}, { recommendationId: recId });
      return { missionId: id, rerun: bump(m, { alternativesOptIn: true }) };
  }
}
