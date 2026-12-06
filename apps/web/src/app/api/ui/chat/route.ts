import { after } from "next/server";
import { onItemSaved } from "@/server/agent/instant";
import { HELP, listText, memoryText } from "@/server/agent/telegram-bot";
import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { requireUser, telegramChatFor } from "@/server/user";
import { sendTelegram, telegramEnabled } from "@/server/notify";
import { desc, eq } from "drizzle-orm";
import { chat } from "@/server/agent/chat";
import { getDb, schema } from "@/server/db";
import { newId, nowIso } from "@/server/ids";
import { findLink, readSharedLink, saveSharedProduct, textBesidesLink } from "@/server/agent/share";
import { prioritize } from "@/server/agent/priority";
import { loadContext } from "@/server/agent/context";
import { money } from "@/server/agent/render";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

const Body = z.object({ message: z.string().min(1).max(1000) });

/** POST /api/ui/chat — one turn with the real agent (same rules and memory as Telegram). */
export const POST = handle(async (req: Request) => {
  const { message } = await parseBody(req, Body);
  const userId = await requireUser();
  // A product link pasted here is saved like the extension does (same as sharing it to the Telegram bot).
  const link = findLink(message);
  if (link) {
    const db = await getDb();
    const log = (role: "user" | "agent", text: string) =>
      db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel: "web", role, text, telegramMessageId: null, createdAt: nowIso() });
    await log("user", message);
    const product = await readSharedLink(link);
    const missionId = await saveSharedProduct(userId, product, textBesidesLink(message) || null);
    await prioritize(await loadContext(userId));
    const p = (await loadContext(userId)).items.find((i) => i.missionId === missionId)?.priority;
    const reply = `Saved to your wishlist: ${product.title}${product.price != null ? ` · ${money(product.price)}` : ""}${p ? ` · section: ${p.bucket}` : ""}.${product.readOk ? "" : " (The shop didn't let me read the page, so I saved the link as is.)"}`;
    await log("agent", reply);
    after(() => onItemSaved(userId, missionId));
    return json({ reply, showItems: [missionId], remembered: [], learned: [], moved: [], rejected: [], fallbackUsed: false }, { req });
  }
  // The bot's read-only commands work here too, answered in code (no AI needed).
  const cmd = message.trim().split(/\s+/)[0].toLowerCase();
  if (["/list", "/memory", "/help", "/start"].includes(cmd)) {
    const db = await getDb();
    const log = (role: "user" | "agent", text: string) =>
      db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel: "web", role, text, telegramMessageId: null, createdAt: nowIso() });
    await log("user", message);
    const reply = cmd === "/list" ? await listText(userId) : cmd === "/memory" ? await memoryText(userId) : HELP;
    await log("agent", reply);
    return json({ reply, showItems: [], remembered: [], learned: [], moved: [], rejected: [], fallbackUsed: false }, { req });
  }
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
  const userId = await requireUser();
  const db = await getDb();
  const rows = await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, userId)).orderBy(desc(schema.chatMessages.createdAt)).limit(100);
  return json(
    { messages: rows.reverse().map((m) => ({ id: m.id, role: m.role, text: m.text, channel: m.channel, createdAt: m.createdAt })) },
    { req },
  );
});
