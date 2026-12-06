import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "../db";
import { DEFAULT_USER_ID } from "../db/schema";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
import type { LlmAdapter } from "../llm/types";
import { addUiItem } from "../ui/feed";
import { loadContext } from "./context";
import { prioritize, priorityInput } from "./priority";

const U = DEFAULT_USER_ID;
beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
});
const bucketOf = async (id: string) => (await (await getDb()).select().from(schema.itemPriorities).where(eq(schema.itemPriorities.missionId, id)))[0]?.bucket;

describe("priority sorting", () => {
  it("a new item is sorted on its own; existing buckets don't move", async () => {
    const a = await addUiItem(U, { name: "Earbuds", note: "my old earbuds died" });
    const b = await addUiItem(U, { name: "Lamp", note: "desk lamp for studying" });
    await prioritize(await loadContext(U), "all");
    // Pretend the agent had put the lamp in someday last time.
    await (await getDb()).update(schema.itemPriorities).set({ bucket: "later" }).where(eq(schema.itemPriorities.missionId, b));
    const c = await addUiItem(U, { name: "Boots", note: "boots are leaking, need them now" });
    const ctx = await loadContext(U);
    const input = priorityInput(ctx);
    expect(input.items.map((i) => i.missionId)).toEqual([c]); // only the new one is sent to the agent
    expect(input.alreadySorted).toHaveLength(2);
    await prioritize(ctx);
    expect(await bucketOf(a)).toBe("priority");
    expect(await bucketOf(b)).toBe("later"); // unchanged
    expect(await bucketOf(c)).toBe("priority");
  });
  it("a full re-sort only happens when asked", async () => {
    const b = await addUiItem(U, { name: "Lamp", note: "desk lamp for studying" });
    await prioritize(await loadContext(U), "all");
    await (await getDb()).update(schema.itemPriorities).set({ bucket: "later" }).where(eq(schema.itemPriorities.missionId, b));
    await prioritize(await loadContext(U));
    expect(await bucketOf(b)).toBe("later");
    await prioritize(await loadContext(U), "all");
    expect(await bucketOf(b)).toBe("deals");
  });

  it("makes 0 LLM calls when all unsorted items have no comment and writes unsorted", async () => {
    let calls = 0;
    const counting: LlmAdapter = {
      provider: "openai",
      model: "gpt-test",
      generateStructured: async () => {
        calls++;
        throw new Error("should not be called");
      },
    };
    setLlm(counting);
    const x = await addUiItem(U, { name: "Mystery Mug", note: "" });
    const y = await addUiItem(U, { name: "Blanket", note: "   " });
    const res = await prioritize(await loadContext(U), "new");
    expect(calls).toBe(0);
    expect(res.fallbackUsed).toBe(false);
    expect(await bucketOf(x)).toBe("unsorted");
    expect(await bucketOf(y)).toBe("unsorted");
  });
});
