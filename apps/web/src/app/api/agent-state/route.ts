import { desc, eq, inArray } from "drizzle-orm";
import { handle, json, preflight } from "@/server/api/http";
import { currentUserId } from "@/server/user";
import { getDb, schema } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** GET /api/agent-state — raw agent rows for the current user, for the live activity page. */
export const GET = handle(async (req: Request) => {
  const userId = await currentUserId();
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  const chat = (await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, userId)).orderBy(desc(schema.chatMessages.createdAt)).limit(40)).reverse();
  const memory = await db.select().from(schema.userMemory).where(eq(schema.userMemory.userId, userId)).orderBy(desc(schema.userMemory.updatedAt));
  const preferences = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId)).orderBy(desc(schema.userPreferences.updatedAt));
  const missions = await db.select().from(schema.missions).where(eq(schema.missions.userId, userId));
  const captures = missions.length ? await db.select().from(schema.captures).where(inArray(schema.captures.id, missions.map((m) => m.captureId))) : [];
  const prios = missions.length ? await db.select().from(schema.itemPriorities).where(inArray(schema.itemPriorities.missionId, missions.map((m) => m.id))) : [];
  const wishlist = missions
    .map((m) => {
      const c = captures.find((x) => x.id === m.captureId);
      const p = prios.find((x) => x.missionId === m.id);
      return {
        id: m.id,
        title: c?.title ?? "?",
        comment: c?.rawComment ?? null,
        source: c?.url.startsWith("lurk://chat/") ? "chat" : "extension",
        state: m.state,
        bucket: p?.bucket ?? null,
        reason: p?.reason ?? null,
        deadline: p?.deadline ?? null,
        setBy: p?.setBy ?? null,
        createdAt: m.createdAt,
        updatedAt: p?.updatedAt && p.updatedAt > m.updatedAt ? p.updatedAt : m.updatedAt,
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const notifications = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, userId)).orderBy(desc(schema.notifications.createdAt)).limit(20);
  return json(
    {
      user: user ? { id: user.id, name: user.name, telegramLinked: !!user.telegramChatId } : null,
      chat: chat.map((c) => ({ id: c.id, role: c.role, text: c.text, channel: c.channel, createdAt: c.createdAt })),
      memory: memory.map((m) => ({ id: m.id, kind: m.kind, content: m.content, remindAt: m.remindAt, status: m.status, source: m.source, updatedAt: m.updatedAt })),
      preferences: preferences.map((p) => ({ id: p.id, key: p.key, value: p.value, direction: p.direction, strength: p.strength, evidence: p.evidence, updatedAt: p.updatedAt })),
      wishlist,
      notifications: notifications.map((n) => ({ id: n.id, channel: n.channel, title: n.title, body: n.body, state: n.state, createdAt: n.createdAt })),
      at: new Date().toISOString(),
    },
    { req },
  );
});
