import { and, eq, isNull } from "drizzle-orm";
import { DEFAULT_USER_ID } from "./db/schema";
import { getDb, schema } from "./db";
import { HttpError } from "./api/http";
import { SESSION_COOKIE, SESSION_HEADER, userForToken } from "./auth";

/**
 * Who is using the app right now.
 *  - Website and extension: ONLY a session token from "Sign in with Telegram" (header X-Lurk-Session or cookie
 *    lurk_session). Their API routes call requireUser(), which never falls back to anyone else's account.
 *  - Dev pages on localhost:3000 (/priorities, /agent): the lurk_user cookie from the header switcher, else
 *    the default user. Scripts use LURK_USER.
 */
export const USER_COOKIE = "lurk_user";

async function sessionUser(): Promise<string | null> {
  try {
    const { cookies, headers } = await import("next/headers");
    const token = (await headers()).get(SESSION_HEADER)?.trim() || (await cookies()).get(SESSION_COOKIE)?.value?.trim();
    return await userForToken(token);
  } catch {
    return null; // outside a request
  }
}

/** For website / extension API routes: the signed-in user, or 401. */
export async function requireUser(): Promise<string> {
  const id = await sessionUser();
  if (!id) throw new HttpError(401, "not_signed_in", "Sign in with your Telegram @username first.");
  return id;
}

/**
 * For API routes the extension and website call that are also used by the localhost dev pages: the signed-in
 * user; only in local development (no session) the dev user from currentUserId(). In production: 401.
 */
export async function apiUser(): Promise<string> {
  const id = await sessionUser();
  if (id) return id;
  if (process.env.NODE_ENV !== "production") return currentUserId();
  throw new HttpError(401, "not_signed_in", "Not signed in.");
}

/** A mission of another user is answered exactly like a missing one (404). */
export async function requireOwnMission(missionId: string, userId: string): Promise<void> {
  const db = await getDb();
  const [m] = await db.select({ userId: schema.missions.userId }).from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
  if (!m || m.userId !== userId) throw new HttpError(404, "not_found", "Mission not found");
}

/** For localhost dev pages and scripts. */
export async function currentUserId(): Promise<string> {
  const fromSession = await sessionUser();
  if (fromSession) return fromSession;
  try {
    const { cookies } = await import("next/headers");
    const fromCookie = (await cookies()).get(USER_COOKIE)?.value?.trim();
    if (fromCookie && (await userExists(fromCookie))) return fromCookie;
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
