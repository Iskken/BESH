import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { telegramChatFor } from "../user";
import { deleteTelegramMessages } from "./telegram-log";

/**
 * Clear the user's conversation with the agent everywhere: the chat history (website Assistant page and
 * the agent's short-term context) and the messages in their Telegram chat. Memory and preferences stay.
 */
export async function clearConversation(userId: string): Promise<{ messages: number; telegramDeleted: number; telegramTooOld: number }> {
  const db = await getDb();
  const chatId = await telegramChatFor(userId);
  // Messages from before the Telegram log existed: their ids are on the chat rows.
  if (chatId) {
    const old = await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, userId));
    const rows = old.filter((m) => m.telegramMessageId).map((m) => ({ chatId, messageId: m.telegramMessageId!, createdAt: m.createdAt }));
    if (rows.length) await db.insert(schema.telegramMessages).values(rows);
  }
  const removed = await db.delete(schema.chatMessages).where(eq(schema.chatMessages.userId, userId)).returning({ id: schema.chatMessages.id });
  const tg = chatId ? await deleteTelegramMessages(chatId) : { deleted: 0, tooOld: 0 };
  return { messages: removed.length, telegramDeleted: tg.deleted, telegramTooOld: tg.tooOld };
}
