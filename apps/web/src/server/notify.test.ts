import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCapture } from "./captures";
import { getDb, resetDbForTests, schema } from "./db";
import { seedDatabase } from "./seed";
import { fakeAdapter, setLlm } from "./llm";
import { runMission } from "./pipeline/mission";
import { rerunAfterPriceChange, simulatePrice } from "./admin";
import { dedupeKey, listNotifications } from "./notify";
import { missionAction } from "./missions";
import { DEMO_PRODUCT } from "./demo";

// These tests count the pipeline's own notifications; the agent's search follow-up is tested separately.
process.env.LURK_INSTANT_FOLLOWUP = "off";
import { getMissionDetail } from "./views";

let n = 0;
async function capture(comment: string | null) {
  const r = await createCapture({ ...DEMO_PRODUCT, price: 19990, currency: "HUF", comment, extraction: {}, idempotencyKey: `ntf-key-${n++}` });
  await runMission(r.missionId, r.revision);
  return r.missionId;
}
const inApp = async () => (await listNotifications()).filter((x) => x.channel === "in_app");

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
});
afterEach(() => vi.unstubAllGlobals());

describe("notification policy", () => {
  it("dedupe key format", async () => {
    expect(dedupeKey("m1", "substitute", "o1", 3980)).toBe("m1:substitute:o1:3980");
    expect(dedupeKey("m1", "needs_input", null, null)).toBe("m1:needs_input:-:-");
  });

  it("a new substitute notifies once; a recheck doesn't notify again", async () => {
    const id = await capture("I urgently need to assemble a wardrobe, but this is expensive.");
    expect((await inApp()).filter((x) => x.missionId === id)).toHaveLength(1);
    const r = await missionAction(id, { action: "recheck" });
    await runMission(id, r.rerun!);
    expect((await inApp()).filter((x) => x.missionId === id)).toHaveLength(1);
  });

  it("entering needs_input notifies", async () => {
    const id = await capture("My friend's birthday is soon; this would be useful.");
    expect((await inApp()).find((x) => x.missionId === id)?.title).toContain("Quick question");
  });

  it("simulated ≥10% drop on an exact match → exactly one notification", async () => {
    const id = await capture(null); // exact mode, buy at 17 990 (ph_003)
    expect((await inApp())).toHaveLength(0);
    const s = await simulatePrice("ph_003", 15000);
    expect(s.affected.map((a) => a.missionId)).toContain(id);
    await rerunAfterPriceChange(s.affected);
    expect((await inApp())).toHaveLength(1);
    expect((await inApp())[0].body).toContain("15 000 Ft");
    expect((await inApp())[0].body).toContain("simulated");
    // same simulation again → nothing new
    const s2 = await simulatePrice("ph_003", 15000);
    await rerunAfterPriceChange(s2.affected);
    expect((await inApp())).toHaveLength(1);
    expect((await getMissionDetail(id))!.exactOffers.find((o) => o.id === "ph_003")?.observationSource).toBe("simulated");
  });

  it("a drop under 10% doesn't notify", async () => {
    await capture(null);
    const s = await simulatePrice("ph_003", 17000); // 5.5% below 17 990
    await rerunAfterPriceChange(s.affected);
    expect((await inApp())).toHaveLength(0);
  });

  it("paused missions get nothing", async () => {
    const id = await capture(null);
    await missionAction(id, { action: "pause" });
    const s = await simulatePrice("ph_003", 10000);
    expect(s.affected).toHaveLength(0);
    await rerunAfterPriceChange([{ missionId: id, revision: 1, baseline: 17990 }]);
    expect((await inApp())).toHaveLength(0);
  });

  it("sends exactly one Telegram message when configured", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "t";
    process.env.TELEGRAM_CHAT_ID = "c";
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await capture(null);
    const s = await simulatePrice("ph_003", 15000);
    await rerunAfterPriceChange(s.affected);
    await rerunAfterPriceChange((await simulatePrice("ph_003", 15000)).affected);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const tg = (await listNotifications()).filter((x) => x.channel === "telegram");
    expect(tg).toHaveLength(1);
    expect(tg[0].state).toBe("sent");
    expect((await (await getDb()).select().from(schema.notifications))).toHaveLength(2);
  });
});
