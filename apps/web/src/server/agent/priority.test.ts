import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "../db";
import { DEFAULT_USER_ID } from "../db/schema";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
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
    await (await getDb()).update(schema.itemPriorities).set({ bucket: "someday" }).where(eq(schema.itemPriorities.missionId, b));
    const c = await addUiItem(U, { name: "Boots", note: "boots are leaking, need them now" });
    const ctx = await loadContext(U);
    const input = priorityInput(ctx);
    expect(input.items.map((i) => i.missionId)).toEqual([c]); // only the new one is sent to the agent
    expect(input.alreadySorted).toHaveLength(2);
    await prioritize(ctx);
    expect(await bucketOf(a)).toBe("urgent");
    expect(await bucketOf(b)).toBe("someday"); // unchanged
    expect(await bucketOf(c)).toBe("urgent");
  });
  it("a full re-sort only happens when asked", async () => {
    const b = await addUiItem(U, { name: "Lamp", note: "desk lamp for studying" });
    await prioritize(await loadContext(U), "all");
    await (await getDb()).update(schema.itemPriorities).set({ bucket: "someday" }).where(eq(schema.itemPriorities.missionId, b));
    await prioritize(await loadContext(U));
    expect(await bucketOf(b)).toBe("someday");
    await prioritize(await loadContext(U), "all");
    expect(await bucketOf(b)).toBe("planned");
  });
});
