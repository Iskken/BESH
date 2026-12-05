import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "./db";
import { seedDatabase } from "./seed";
import { logout, startLogin, userForToken, verifyLogin } from "./auth";

let sent: string[] = [];
beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  process.env.TELEGRAM_BOT_TOKEN = "test";
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body).text);
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
  }));
  const db = await getDb();
  await db.insert(schema.users).values({ id: "usr_friend", name: "Friend", persona: null, about: null, telegramChatId: "555", telegramUsername: "friend_tg", createdAt: "2026-12-05T00:00:00Z" });
});
afterEach(() => vi.unstubAllGlobals());

describe("sign in with Telegram", () => {
  it("sends a code to that Telegram chat and turns it into a session for that user only", async () => {
    await expect(startLogin("@Friend_TG")).resolves.toEqual({ sentTo: "@friend_tg" });
    const code = sent[0].match(/\d{6}/)![0];
    await expect(verifyLogin("friend_tg", "000000", "web")).rejects.toThrow(/wrong/);
    const s = await verifyLogin("@friend_tg", code, "web");
    expect(s.userId).toBe("usr_friend");
    expect(await userForToken(s.token)).toBe("usr_friend");
    await expect(verifyLogin("friend_tg", code, "web")).rejects.toThrow(); // codes are single-use
    await logout(s.token);
    expect(await userForToken(s.token)).toBeNull();
  });
  it("refuses unknown usernames and never falls back to another account", async () => {
    await expect(startLogin("@nobody_here")).rejects.toThrow(/No Lurk account/);
    expect(await userForToken("made-up-token")).toBeNull();
    expect(await userForToken(null)).toBeNull();
  });
  it("locks a code after 5 wrong tries", async () => {
    await startLogin("friend_tg");
    const code = sent[0].match(/\d{6}/)![0];
    for (let i = 0; i < 5; i++) await expect(verifyLogin("friend_tg", "111111", "web")).rejects.toThrow();
    await expect(verifyLogin("friend_tg", code, "web")).rejects.toThrow(/expired or was tried too often/);
    const db = await getDb();
    expect((await db.select().from(schema.loginCodes).where(eq(schema.loginCodes.userId, "usr_friend")))[0].attempts).toBe(5);
  });
});
