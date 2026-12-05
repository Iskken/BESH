import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { nowIso } from "../ids";

/** Remember a Telegram message id (sent or received) for a chat. Never throws. */
export async function logTelegramMessage(chatId: string, messageId: number | undefined | null): Promise<void> {
  if (!messageId) return;
  try {
    const db = await getDb();
    await db.insert(schema.telegramMessages).values({ chatId, messageId, createdAt: nowIso() });
  } catch {
    // Logging must never break messaging.
  }
}

/**
 * Delete the chat's messages in Telegram (bots may delete both sides of a private chat, but only
 * messages younger than 48 hours). Returns how many were deleted and how many were too old.
 */
export async function deleteTelegramMessages(chatId: string): Promise<{ deleted: number; tooOld: number }> {
  const db = await getDb();
  const rows = await db.select().from(schema.telegramMessages).where(eq(schema.telegramMessages.chatId, chatId));
  const cutoff = Date.now() - 47.5 * 3600_000;
  const fresh = [...new Set(rows.filter((r) => Date.parse(r.createdAt) > cutoff).map((r) => r.messageId))];
  const tooOld = rows.length - fresh.length;
  let deleted = 0;
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (token) {
    for (let i = 0; i < fresh.length; i += 100) {
      const batch = fresh.slice(i, i + 100);
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/deleteMessages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, message_ids: batch }),
        });
        if (res.ok) deleted += batch.length;
      } catch {
        // Network hiccup: those messages simply stay on the phone.
      }
    }
  }
  await db.delete(schema.telegramMessages).where(eq(schema.telegramMessages.chatId, chatId));
  return { deleted, tooOld };
}
