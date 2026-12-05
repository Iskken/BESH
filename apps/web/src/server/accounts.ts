import { randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { newId, nowIso } from "./ids";
import { HttpError } from "./api/http";
import { logEvent } from "./log";

/**
 * Accounts without registration. The extension creates an anonymous account on first run and keeps its session
 * token; that token is the account. The website gets the same account through a one-time handoff code the
 * extension opens it with, and the user can connect Telegram from the profile page (a one-time /start link).
 * Connecting Telegram also makes the account recoverable: "Sign in with Telegram" restores it on a new device.
 * One-time codes live in the settings table (`handoff:<code>`, `tglink:<code>`), are taken atomically and expire.
 */

/** Anonymous accounts one IP address may create per hour. */
const ANON_PER_IP_PER_HOUR = 20;
const HANDOFF_TTL_MS = 2 * 60_000;
const TELEGRAM_LINK_TTL_MS = 15 * 60_000;
/** Name of an account nobody has named yet (anonymous, from the extension). */
export const ANONYMOUS_NAME = "You";

const token = (bytes: number) => randomBytes(bytes).toString("base64url");

export async function newSession(userId: string, client: "web" | "extension"): Promise<string> {
  const db = await getDb();
  const t = token(32);
  await db.insert(schema.sessions).values({ token: t, userId, client, createdAt: nowIso(), lastSeenAt: nowIso() });
  return t;
}

/** A new account with no name and no Telegram, for the extension's first run. */
export async function createAnonymousAccount(client: "web" | "extension", ip: string | null): Promise<{ token: string; userId: string }> {
  const db = await getDb();
  // Count per IP and hour in one atomic upsert, so parallel requests can't slip past the limit.
  const key = `anon_rate:${ip ?? "unknown"}:${nowIso().slice(0, 13)}`;
  const [row] = await db
    .insert(schema.settings)
    .values({ key, value: "1" })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: sql`(${schema.settings.value}::int + 1)::text` } })
    .returning({ value: schema.settings.value });
  if (Number(row.value) > ANON_PER_IP_PER_HOUR) throw new HttpError(429, "too_many_accounts", "Too many new accounts from this network. Try again later.");
  const userId = newId("usr");
  await db.insert(schema.users).values({ id: userId, name: ANONYMOUS_NAME, persona: null, about: null, telegramChatId: null, createdAt: nowIso() });
  logEvent("account.anonymous", { userId, client });
  return { token: await newSession(userId, client), userId };
}

/** Store a one-time code for this user; it can be taken once, before it expires. */
async function putCode(prefix: string, userId: string, ttlMs: number): Promise<string> {
  const db = await getDb();
  const code = token(24);
  await db.insert(schema.settings).values({ key: `${prefix}:${code}`, value: JSON.stringify({ userId, expiresAt: new Date(Date.now() + ttlMs).toISOString() }) });
  return code;
}

async function takeCode(prefix: string, code: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) return null;
  const db = await getDb();
  const [row] = await db.delete(schema.settings).where(eq(schema.settings.key, `${prefix}:${code}`)).returning();
  if (!row) return null;
  const v = JSON.parse(row.value) as { userId: string; expiresAt: string };
  return v.expiresAt > nowIso() ? v.userId : null;
}

/** The extension hands this code to the Lurk website so it signs in to the same account: two minutes, once. */
export const createHandoff = (userId: string) => putCode("handoff", userId, HANDOFF_TTL_MS);

/** The website trades the handoff code for its own session on the same account. */
export async function redeemHandoff(code: string): Promise<{ token: string; userId: string }> {
  const userId = await takeCode("handoff", code);
  if (!userId) throw new HttpError(400, "bad_handoff", "This link has expired. Open your wishlist from the extension again.");
  return { token: await newSession(userId, "web"), userId };
}

/** "Connect Telegram" on the profile page: a t.me link whose /start payload links the chat to this account. */
export async function createTelegramLink(userId: string, botUsername: string): Promise<{ url: string }> {
  const code = await putCode("tglink", userId, TELEGRAM_LINK_TTL_MS);
  return { url: `https://t.me/${botUsername}?start=${code}` };
}

export const takeTelegramLink = (code: string) => takeCode("tglink", code);

/** Tables whose rows belong to a user, moved over when two accounts become one. */
const OWNED = [schema.captures, schema.missions, schema.insights, schema.feedback, schema.notifications, schema.userMemory, schema.userPreferences, schema.chatMessages, schema.sessions] as const;

/**
 * Link a Telegram chat to an account. If that chat already had its own Lurk account (people who started with
 * the bot), that account's wishlist, memory, preferences, chat and sessions move into this one and the old
 * account is archived, so the user ends up with one wishlist.
 */
export async function linkTelegramChat(userId: string, chatId: string, username: string | null, firstName: string | null): Promise<{ merged: boolean; name: string }> {
  const db = await getDb();
  const handle = username?.trim().replace(/^@+/, "").toLowerCase() || null;
  const [me] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!me || me.archivedAt) throw new HttpError(404, "not_found", "Account not found");
  const [old] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.telegramChatId, chatId), isNull(schema.users.archivedAt)))
    .limit(1);
  let merged = false;
  await db.transaction(async (tx) => {
    if (old && old.id !== userId) {
      for (const t of OWNED) await tx.update(t).set({ userId }).where(eq(t.userId, old.id));
      await tx.update(schema.users).set({ telegramChatId: null, telegramUsername: null, archivedAt: nowIso() }).where(eq(schema.users.id, old.id));
      merged = true;
    }
    // A username moves with the Telegram account: free it from any other account first.
    if (handle) await tx.update(schema.users).set({ telegramUsername: null }).where(eq(schema.users.telegramUsername, handle));
    const name = me.name === ANONYMOUS_NAME ? (old && old.id !== userId ? old.name : null) || firstName || (handle ? `@${handle}` : me.name) : me.name;
    await tx.update(schema.users).set({ telegramChatId: chatId, telegramUsername: handle, name }).where(eq(schema.users.id, userId));
  });
  logEvent("account.telegram_linked", { userId, merged, from: merged ? old!.id : null });
  const [after] = await db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  return { merged, name: after?.name ?? me.name };
}
