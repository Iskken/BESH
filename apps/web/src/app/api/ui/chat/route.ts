import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { currentUserId, telegramChatFor } from "@/server/user";
import { sendTelegram, telegramEnabled } from "@/server/notify";
import { desc, eq } from "drizzle-orm";
import { chat } from "@/server/agent/chat";
import { getDb, schema } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

const Body = z.object({ message: z.string().min(1).max(1000) });

/** POST /api/ui/chat — one turn with the real agent (same rules and memory as Telegram). */
export const POST = handle(async (req: Request) => {
  const { message } = await parseBody(req, Body);
  const userId = await currentUserId();
  const r = await chat(userId, message, "web");
  // Mirror the exchange into the user's Telegram chat so both places show the same conversation.
  // (A bot can't post as the user, so the user's message is quoted.)
  const chatId = await telegramChatFor(userId);
  if (chatId && (await telegramEnabled())) {
    const notes = [...r.remembered.map((m) => `🧠 Remembered: ${m}`), ...r.learned.map((m) => `✨ Learned: ${m}`), ...r.moved.map((m) => `↕️ Moved: ${m}`)];
    await sendTelegram(`🖥 You, on the website:\n${message}`, chatId);
    await sendTelegram([r.reply, notes.join("\n")].filter(Boolean).join("\n\n"), chatId);
  }
  return json(
    { reply: r.reply, showItems: r.showItems, remembered: r.remembered, learned: r.learned, moved: r.moved, rejected: r.rejected.map((x) => x.what), fallbackUsed: r.fallbackUsed },
    { req },
  );
});

/** GET /api/ui/chat — the shared conversation with the agent (Telegram and web), oldest first. */
export const GET = handle(async (req: Request) => {
  const userId = await currentUserId();
  const db = await getDb();
  const rows = await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, userId)).orderBy(desc(schema.chatMessages.createdAt)).limit(100);
  return json(
    { messages: rows.reverse().map((m) => ({ id: m.id, role: m.role, text: m.text, channel: m.channel, createdAt: m.createdAt })) },
    { req },
  );
});
