import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "./db";
import { newId, nowIso } from "./ids";
import { createCapture } from "./captures";
import { DEMO_PRODUCT } from "./demo";
import { userForToken } from "./auth";
import { createAnonymousAccount, createHandoff, createTelegramLink, linkTelegramChat, redeemHandoff, takeTelegramLink } from "./accounts";
import { requireOwnMission } from "./user";

beforeEach(async () => {
  await resetDbForTests();
});

const save = (userId: string, key: string) =>
  createCapture({ ...DEMO_PRODUCT, url: `https://shop.example/${key}`, price: 19990, currency: "HUF", comment: null, extraction: {}, idempotencyKey: key }, { userId });

describe("anonymous accounts", () => {
  it("each first run gets its own account and a working session", async () => {
    const a = await createAnonymousAccount("extension", "1.2.3.4");
    const b = await createAnonymousAccount("extension", "1.2.3.4");
    expect(a.userId).not.toBe(b.userId);
    expect(await userForToken(a.token)).toBe(a.userId);
    expect(await userForToken(b.token)).toBe(b.userId);
  });

  it("limits new accounts per network and hour", async () => {
    for (let i = 0; i < 20; i++) await createAnonymousAccount("extension", "9.9.9.9");
    await expect(createAnonymousAccount("extension", "9.9.9.9")).rejects.toMatchObject({ status: 429 });
    await expect(createAnonymousAccount("extension", "8.8.8.8")).resolves.toBeTruthy();
  });

  it("wishlists are separate: another user's item answers like a missing one", async () => {
    const a = await createAnonymousAccount("extension", null);
    const b = await createAnonymousAccount("extension", null);
    const { missionId } = await save(a.userId, "a-item");
    await expect(requireOwnMission(missionId, a.userId)).resolves.toBeUndefined();
    await expect(requireOwnMission(missionId, b.userId)).rejects.toMatchObject({ status: 404 });
  });
});

describe("website handoff", () => {
  it("opens the website on the same account, once", async () => {
    const a = await createAnonymousAccount("extension", null);
    const code = await createHandoff(a.userId);
    const web = await redeemHandoff(code);
    expect(web.userId).toBe(a.userId);
    expect(await userForToken(web.token)).toBe(a.userId);
    await expect(redeemHandoff(code)).rejects.toMatchObject({ status: 400 });
  });

  it("an expired code doesn't work", async () => {
    const a = await createAnonymousAccount("extension", null);
    const code = await createHandoff(a.userId);
    const db = await getDb();
    await db.update(schema.settings).set({ value: JSON.stringify({ userId: a.userId, expiresAt: "2000-01-01T00:00:00.000Z" }) }).where(eq(schema.settings.key, `handoff:${code}`));
    await expect(redeemHandoff(code)).rejects.toMatchObject({ status: 400 });
  });
});

describe("connect Telegram", () => {
  it("links the chat; the link works once", async () => {
    const a = await createAnonymousAccount("extension", null);
    const { url } = await createTelegramLink(a.userId, "lurkagentbot");
    const code = new URL(url).searchParams.get("start")!;
    expect(url).toMatch(/^https:\/\/t\.me\/lurkagentbot\?start=/);
    expect(await takeTelegramLink(code)).toBe(a.userId);
    expect(await takeTelegramLink(code)).toBeNull();
    const r = await linkTelegramChat(a.userId, "555", "Anna_K", "Anna");
    expect(r).toEqual({ merged: false, name: "Anna" });
    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, a.userId));
    expect(u).toMatchObject({ telegramChatId: "555", telegramUsername: "anna_k" });
  });

  it("a chat that already had its own wishlist (started with the bot) is merged into the account", async () => {
    const db = await getDb();
    const botUser = newId("usr");
    await db.insert(schema.users).values({ id: botUser, name: "Bence", persona: null, about: null, telegramChatId: "777", telegramUsername: "bence", createdAt: nowIso() });
    const fromBot = await save(botUser, "bot-item");
    const a = await createAnonymousAccount("extension", null);
    const fromExtension = await save(a.userId, "ext-item");

    const r = await linkTelegramChat(a.userId, "777", "bence", "Bence");
    expect(r).toEqual({ merged: true, name: "Bence" });
    const mine = await db.select({ id: schema.missions.id }).from(schema.missions).where(eq(schema.missions.userId, a.userId));
    expect(mine.map((m) => m.id).sort()).toEqual([fromBot.missionId, fromExtension.missionId].sort());
    const [old] = await db.select().from(schema.users).where(eq(schema.users.id, botUser));
    expect(old).toMatchObject({ telegramChatId: null, telegramUsername: null });
    expect(old.archivedAt).toBeTruthy();
    const [me] = await db.select().from(schema.users).where(eq(schema.users.id, a.userId));
    expect(me).toMatchObject({ telegramChatId: "777", telegramUsername: "bence", name: "Bence" });
  });
});
