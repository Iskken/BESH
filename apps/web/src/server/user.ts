import { and, eq, isNull } from "drizzle-orm";
import { DEFAULT_USER_ID } from "./db/schema";
import { getDb, schema } from "./db";

/**
 * Who is using the app right now. No auth (out of scope): the web app keeps the chosen user in a
 * `lurk_user` cookie, the extension may send an `X-Lurk-User` header, scripts use LURK_USER.
 * Anything else is the default user.
 */
export const USER_COOKIE = "lurk_user";

export async function currentUserId(): Promise<string> {
  try {
    const { cookies, headers } = await import("next/headers");
    const h = await headers();
    const fromHeader = h.get("x-lurk-user")?.trim();
    const fromCookie = (await cookies()).get(USER_COOKIE)?.value?.trim();
    const id = fromHeader || fromCookie;
    if (id && (await userExists(id))) return id;
  } catch {
    // Outside a request (scripts, tests).
  }
  return process.env.LURK_USER?.trim() || DEFAULT_USER_ID;
}

async function userExists(id: string): Promise<boolean> {
  const db = await getDb();
  const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.id, id), isNull(schema.users.archivedAt))).limit(1);
  return !!u;
}

/** Active (not archived) users. */
export async function listUsers() {
  const db = await getDb();
  return db.select().from(schema.users).where(isNull(schema.users.archivedAt)).orderBy(schema.users.createdAt);
}

export async function userByTelegramChat(chatId: string) {
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.telegramChatId, chatId), isNull(schema.users.archivedAt))).limit(1);
  return u ?? null;
}

/** Telegram chat for a user; the default user falls back to TELEGRAM_CHAT_ID from env. */
export async function telegramChatFor(userId: string): Promise<string | null> {
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (u?.telegramChatId) return u.telegramChatId;
  if (userId === DEFAULT_USER_ID) return process.env.TELEGRAM_CHAT_ID?.trim() || null;
  return null;
}

export { DEFAULT_USER_ID };
