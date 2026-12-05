import { randomBytes, randomInt } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "./db";
import { newId, nowIso } from "./ids";
import { HttpError } from "./api/http";
import { sendTelegram } from "./notify";

/**
 * Sign in with Telegram: the website and the extension identify a user only by a session token, obtained by
 * typing your Telegram @username and the one-time code the bot sends to that Telegram chat. The bot learns
 * each user's @username when they message it. There is no default account for web/extension requests.
 */

export const SESSION_HEADER = "x-lurk-session";
export const SESSION_COOKIE = "lurk_session";
const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;

export const normUsername = (raw: string) => raw.trim().replace(/^@+/, "").toLowerCase();

/** Step 1: send a sign-in code to the Telegram account with this @username. */
export async function startLogin(rawUsername: string): Promise<{ sentTo: string }> {
  const username = normUsername(rawUsername);
  if (!/^[a-z0-9_]{4,32}$/.test(username)) throw new HttpError(400, "bad_username", "That doesn't look like a Telegram username. It's the @name in your Telegram profile.");
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(and(eq(schema.users.telegramUsername, username), isNull(schema.users.archivedAt))).limit(1);
  if (!user?.telegramChatId)
    throw new HttpError(404, "unknown_username", `No Lurk account for @${username} yet. Open Telegram, send any message to @lurkagentbot, then try again.`);
  const code = String(randomInt(100000, 1000000));
  await db.insert(schema.loginCodes).values({ id: newId("code"), userId: user.id, code, attempts: 0, expiresAt: new Date(Date.now() + CODE_TTL_MS).toISOString(), usedAt: null });
  const ok = await sendTelegram(`🔐 Your Lurk sign-in code: ${code}\nIt works for 10 minutes. If you didn't ask for it, ignore this message.`, user.telegramChatId);
  if (!ok) throw new HttpError(502, "telegram_failed", "Couldn't send the code to Telegram. Try again in a moment.");
  return { sentTo: `@${username}` };
}

/** Step 2: check the code and create a session. */
export async function verifyLogin(rawUsername: string, code: string, client: "web" | "extension"): Promise<{ token: string; userId: string; name: string }> {
  const username = normUsername(rawUsername);
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(and(eq(schema.users.telegramUsername, username), isNull(schema.users.archivedAt))).limit(1);
  if (!user) throw new HttpError(400, "bad_code", "That code didn't work. Ask for a new one.");
  const codes = await db
    .select()
    .from(schema.loginCodes)
    .where(and(eq(schema.loginCodes.userId, user.id), isNull(schema.loginCodes.usedAt), gt(schema.loginCodes.expiresAt, nowIso())));
  const live = codes.sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0];
  if (!live || live.attempts >= MAX_ATTEMPTS) throw new HttpError(400, "bad_code", "That code expired or was tried too often. Ask for a new one.");
  if (live.code !== code.trim()) {
    await db.update(schema.loginCodes).set({ attempts: live.attempts + 1 }).where(eq(schema.loginCodes.id, live.id));
    throw new HttpError(400, "bad_code", "That code is wrong. Check the latest message from @lurkagentbot.");
  }
  await db.update(schema.loginCodes).set({ usedAt: nowIso() }).where(eq(schema.loginCodes.id, live.id));
  const token = randomBytes(32).toString("base64url");
  await db.insert(schema.sessions).values({ token, userId: user.id, client, createdAt: nowIso(), lastSeenAt: nowIso() });
  return { token, userId: user.id, name: user.name };
}

export async function userForToken(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  const db = await getDb();
  const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.token, token)).limit(1);
  if (!s) return null;
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, s.userId)).limit(1);
  if (!u || u.archivedAt) return null;
  // Touch at most once a minute.
  if (Date.now() - Date.parse(s.lastSeenAt) > 60_000) await db.update(schema.sessions).set({ lastSeenAt: nowIso() }).where(eq(schema.sessions.token, token));
  return s.userId;
}

export async function logout(token: string | null | undefined): Promise<void> {
  if (!token) return;
  const db = await getDb();
  await db.delete(schema.sessions).where(eq(schema.sessions.token, token));
}

/** Sign every browser and extension out of an account (e.g. after sharing it by mistake). */
export async function signOutEverywhere(userId: string): Promise<number> {
  const db = await getDb();
  const r = await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId)).returning({ t: schema.sessions.token });
  return r.length;
}
