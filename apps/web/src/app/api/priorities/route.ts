import { z } from "zod";
import { max, eq, inArray } from "drizzle-orm";
import { handle, json, parseBody, preflight, HttpError } from "@/server/api/http";
import { currentUserId } from "@/server/user";
import { loadContext } from "@/server/agent/context";
import { prioritize, setPriorityByUser, BUCKETS } from "@/server/agent/priority";
import { toBoard } from "@/server/agent/board";
import { getDb, schema } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

async function board(userId: string) {
  const ctx = await loadContext(userId);
  const db = await getDb();
  const ids = ctx.items.map((i) => i.missionId);
  const [r] = ids.length ? await db.select({ at: max(schema.itemPriorities.updatedAt) }).from(schema.itemPriorities).where(inArray(schema.itemPriorities.missionId, ids)) : [{ at: null }];
  return toBoard(ctx, r?.at ?? null);
}

/** GET /api/priorities — the current user's wishlist grouped by the agent's buckets. */
export const GET = handle(async (req: Request) => json(await board(await currentUserId()), { req }));

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resort") }),
  z.object({ action: z.literal("move"), missionId: z.string(), bucket: z.enum(BUCKETS) }),
  z.object({ action: z.literal("release"), missionId: z.string() }),
]);

/** POST /api/priorities — re-sort with the agent, move an item by hand, or hand an item back to the agent. */
export const POST = handle(async (req: Request) => {
  const a = await parseBody(req, Action);
  const userId = await currentUserId();
  let fallbackUsed = false;
  if (a.action !== "resort") {
    const db = await getDb();
    const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, a.missionId)).limit(1);
    if (!m || m.userId !== userId) throw new HttpError(404, "not_found", "Item not found");
  }
  if (a.action === "resort") fallbackUsed = (await prioritize(await loadContext(userId), "all")).fallbackUsed;
  if (a.action === "move") await setPriorityByUser(a.missionId, a.bucket, "Moved by you.");
  if (a.action === "release") {
    const db = await getDb();
    // Hand just this item back: drop its bucket and let the agent sort it against the others.
    await db.delete(schema.itemPriorities).where(eq(schema.itemPriorities.missionId, a.missionId));
    fallbackUsed = (await prioritize(await loadContext(userId))).fallbackUsed;
  }
  return json({ ...(await board(userId)), fallbackUsed }, { req });
});
