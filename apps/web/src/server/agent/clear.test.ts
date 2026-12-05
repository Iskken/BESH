import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "../db";
import { DEFAULT_USER_ID } from "../db/schema";
import { seedDatabase } from "../seed";
import { clearConversation } from "./clear";
import { remember } from "./memory";

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  delete process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_CHAT_ID = "123";
});

describe("clear chat", () => {
  it("removes the conversation and the Telegram log, keeps memory", async () => {
    const db = await getDb();
    const now = new Date().toISOString();
    await db.insert(schema.chatMessages).values([
      { id: "c1", userId: DEFAULT_USER_ID, channel: "telegram", role: "user", text: "hi", telegramMessageId: 7, createdAt: now },
      { id: "c2", userId: DEFAULT_USER_ID, channel: "web", role: "agent", text: "hello", telegramMessageId: null, createdAt: now },
    ]);
    await db.insert(schema.telegramMessages).values({ chatId: "123", messageId: 8, createdAt: now });
    await remember(DEFAULT_USER_ID, { kind: "fact", content: "son's birthday is Dec 18", remindAt: null, missionId: null, source: "telegram" });
    const r = await clearConversation(DEFAULT_USER_ID);
    expect(r.messages).toBe(2);
    expect(await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, DEFAULT_USER_ID))).toHaveLength(0);
    expect(await db.select().from(schema.telegramMessages)).toHaveLength(0);
    expect(await db.select().from(schema.userMemory)).toHaveLength(1);
  });
});
