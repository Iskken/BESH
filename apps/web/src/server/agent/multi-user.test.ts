import { beforeEach, describe, expect, it } from "vitest";
import { createCapture } from "../captures";
import { getDb, resetDbForTests, schema } from "../db";
import { DEFAULT_USER_ID } from "../db/schema";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
import { DEMO_PRODUCT } from "../demo";
import { listMissions } from "../views";
import { loadContext } from "./context";
import { learnPreference, remember } from "./memory";

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
  delete process.env.LURK_USER;
  const db = await getDb();
  await db.insert(schema.users).values({ id: "usr_b", name: "B", persona: null, about: null, telegramChatId: null, createdAt: "2026-12-05T00:00:00Z" });
});

describe("many users", () => {
  it("keeps wishlists, memory and preferences apart", async () => {
    await createCapture({ ...DEMO_PRODUCT, price: 19990, currency: "HUF", comment: "for me", extraction: {}, idempotencyKey: "mu-1" });
    process.env.LURK_USER = "usr_b";
    await createCapture({ ...DEMO_PRODUCT, price: 19990, currency: "HUF", comment: "for B", extraction: {}, idempotencyKey: "mu-2" });
    await remember("usr_b", { kind: "goal", content: "winter clothes", remindAt: null, missionId: null, source: "telegram" });
    await learnPreference("usr_b", { key: "brand", value: "Xiaomi", direction: "likes", strength: 0.5, source: "test", note: "n" });

    expect((await listMissions()).missions).toHaveLength(1); // web view follows the current user (LURK_USER here)
    const b = await loadContext("usr_b");
    const me = await loadContext(DEFAULT_USER_ID);
    expect(b.items.map((i) => i.comment)).toEqual(["for B"]);
    expect(me.items.map((i) => i.comment)).toEqual(["for me"]);
    expect(b.memory.map((m) => m.content)).toEqual(["winter clothes"]);
    expect(me.memory).toHaveLength(0);
    expect(me.preferences).toHaveLength(0);
    expect(b.preferences[0]).toMatchObject({ key: "brand", value: "xiaomi", direction: "likes" });
  });
  it("old rows and the extension default to the default user", async () => {
    const r = await createCapture({ ...DEMO_PRODUCT, price: 19990, currency: "HUF", comment: null, extraction: {}, idempotencyKey: "mu-3" });
    const db = await getDb();
    const rows = await db.select().from(schema.missions);
    expect(rows.find((m) => m.id === r.missionId)?.userId).toBe(DEFAULT_USER_ID);
  });
});
