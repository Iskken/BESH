import { z } from "zod";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { handle, json, parseBody, preflight, HttpError } from "@/server/api/http";
import { getDb, schema } from "@/server/db";
import { nowIso } from "@/server/ids";
import { runMission } from "@/server/pipeline/mission";
import { requireUser } from "@/server/user";
import { applyUiAction, uiState } from "@/server/ui/feed";
import { buildProfile } from "@/server/agent/profile";
import { buildPlan } from "@/server/agent/plan";
import { prioritize } from "@/server/agent/priority";
import { loadContext } from "@/server/agent/context";
import { logEvent } from "@/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("remove"), id: z.string() }),
  z.object({ action: z.literal("restore"), id: z.string() }),
  z.object({ action: z.literal("priority"), id: z.string(), on: z.boolean() }),
  z.object({ action: z.literal("later"), id: z.string(), on: z.boolean() }),
  z.object({ action: z.literal("bucket"), id: z.string(), bucket: z.enum(["priority", "deals", "later", "upcoming", "unsorted"]) }),
  z.object({ action: z.literal("note"), id: z.string(), note: z.string().max(1000) }),
  z.object({ action: z.literal("deadline"), id: z.string(), deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
  z.object({ action: z.literal("meta"), id: z.string(), targetPrice: z.number().int().nonnegative().nullish(), occasion: z.string().max(100).nullish() }),
  z.object({ action: z.literal("order"), ids: z.array(z.string()).max(500) }),
  /** Confirm (or edit) a purchase: what the user paid for the item, without delivery, in the item's currency. */
  z.object({ action: z.literal("purchase"), id: z.string(), paid: z.number().int().nonnegative().max(1_000_000_000) }),
  z.object({
    action: z.literal("goal"),
    goal: z.object({
      id: z.string().max(40).optional(),
      name: z.string().trim().min(1).max(60),
      cost: z.number().int().positive().max(1_000_000_000).nullable(),
      currency: z.string().regex(/^[A-Z]{3}$/),
    }),
  }),
  z.object({ action: z.literal("goal_remove"), goalId: z.string().max(40) }),
  z.object({ action: z.literal("goal_prompt_skip") }),
  /** "Not true" on something the agent learned about the user: removed now, never asserted again. */
  z.object({ action: z.literal("profile_reject"), statement: z.string().trim().min(1).max(300) }),
  /** Rebuild the agent's profile of the user now (in the background; the next state shows it). */
  z.object({ action: z.literal("profile_refresh") }),
  /** Rebuild the purchasing plan now (in the background; the next state shows it). */
  z.object({ action: z.literal("plan_refresh") }),
  z.object({ action: z.literal("nudge_dismiss"), id: z.string(), kind: z.enum(["target", "cheaper", "goal", "recent"]) }),
  z.object({ action: z.literal("nudge_snooze"), id: z.string(), until: z.string().datetime(), remindAt: z.string().datetime().nullish() }),
  /** Search the stores again (fresh), or rebuild the item's page from what was already found. */
  z.object({ action: z.literal("research"), id: z.string(), fresh: z.boolean() }),
  z.object({
    action: z.literal("profile"),
    patch: z.object({
      name: z.string().max(60).optional(),
      email: z.string().max(200).optional(),
      country: z.string().trim().min(1).max(80).optional(),
      language: z.string().trim().min(1).max(40).optional(),
      currency: z.string().regex(/^[A-Z]{3}$/).optional(),
      monthlyBudget: z.number().int().nonnegative().nullable().optional(),
      preferences: z.array(z.string().max(60)).max(30).optional(),
      retailers: z.array(z.string().max(60)).max(30).optional(),
      notifications: z.object({ deals: z.boolean(), deadlines: z.boolean(), weekly: z.boolean() }).optional(),
      telegramChatId: z.string().max(64).nullable().optional(),
      telegramUsername: z.string().max(64).nullable().optional(),
    }),
  }),
]);

/** POST /api/ui/actions — the user's own edits from the UI (never the agent). Returns the fresh state. */
export const POST = handle(async (req: Request) => {
  const a = await parseBody(req, Action);
  const userId = await requireUser();
  if (a.action === "plan_refresh") {
    after(() => buildPlan(userId, { force: true }).then(() => undefined));
    return json(await uiState(userId), { req });
  }
  if (a.action === "profile_refresh") {
    after(() => buildProfile(userId, { force: true }).then(() => undefined));
    return json(await uiState(userId), { req });
  }
  if (a.action === "research") {
    const db = await getDb();
    const [m] = await db.select().from(schema.missions).where(and(eq(schema.missions.id, a.id), eq(schema.missions.userId, userId))).limit(1);
    if (!m) throw new HttpError(404, "not_found", "Item not found");
    // Shown as "searching" right away; a fresh search clears the claim so discovery runs again.
    await db
      .update(schema.missions)
      .set({ researchStatus: "researching", updatedAt: nowIso(), ...(a.fresh ? { liveSearchedAt: null } : {}) })
      .where(eq(schema.missions.id, m.id));
    after(() => runMission(m.id, m.revision));
    return json(await uiState(userId), { req });
  }
  try {
    await applyUiAction(userId, a);
  } catch (e) {
    if ((e as { status?: number }).status === 404) throw new HttpError(404, "not_found", "Item not found");
    throw e;
  }
  // A new note or buy-before date changes why/when they want it: let the agent sort the item again
  // (unless the user put it in a section themselves).
  if (a.action === "note" || a.action === "deadline") after(() => resortItem(userId, a.id));
  return json(await uiState(userId), { req });
});

async function resortItem(userId: string, missionId: string): Promise<void> {
  try {
    const db = await getDb();
    const [cur] = await db.select().from(schema.itemPriorities).where(eq(schema.itemPriorities.missionId, missionId)).limit(1);
    if (cur?.setBy === "user") return;
    const deadline = cur?.deadline ?? null;
    if (cur) await db.delete(schema.itemPriorities).where(eq(schema.itemPriorities.missionId, missionId));
    await prioritize(await loadContext(userId));
    // Keep the user's buy-before date if the agent didn't read one from the note.
    const [now] = await db.select().from(schema.itemPriorities).where(eq(schema.itemPriorities.missionId, missionId)).limit(1);
    if (now && !now.deadline && deadline && /^20\d\d-\d\d-\d\d$/.test(deadline)) {
      await db.update(schema.itemPriorities).set({ deadline, bucket: now.bucket === "priority" ? "priority" : "upcoming", reason: now.bucket === "priority" ? now.reason : `You need it by ${deadline}.`, updatedAt: nowIso() }).where(eq(schema.itemPriorities.missionId, missionId));
    }
  } catch (e) {
    logEvent("agent.resort_failed", { missionId, error: String(e).slice(0, 200) });
  }
}
