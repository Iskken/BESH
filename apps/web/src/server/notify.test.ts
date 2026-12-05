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
import { getMissionDetail } from "./views";

let n = 0;
async function capture(comment: string | null) {
  const r = createCapture({ ...DEMO_PRODUCT, price: 19990, currency: "HUF", comment, extraction: {}, idempotencyKey: `ntf-key-${n++}` });
  await runMission(r.missionId, r.revision);
  return r.missionId;
}
const inApp = () => listNotifications().filter((x) => x.channel === "in_app");

beforeEach(() => {
  resetDbForTests();
  seedDatabase();
  setLlm(fakeAdapter());
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
});
afterEach(() => vi.unstubAllGlobals());

describe("notification policy", () => {
  it("dedupe key format", () => {
    expect(dedupeKey("m1", "substitute", "o1", 3980)).toBe("m1:substitute:o1:3980");
    expect(dedupeKey("m1", "needs_input", null, null)).toBe("m1:needs_input:-:-");
  });

  it("a new substitute notifies once; a recheck doesn't notify again", async () => {
    const id = await capture("I urgently need to assemble a wardrobe, but this is expensive.");
    expect(inApp().filter((x) => x.missionId === id)).toHaveLength(1);
    const r = missionAction(id, { action: "recheck" });
    await runMission(id, r.rerun!);
    expect(inApp().filter((x) => x.missionId === id)).toHaveLength(1);
  });

  it("entering needs_input notifies", async () => {
    const id = await capture("My friend's birthday is soon; this would be useful.");
    expect(inApp().find((x) => x.missionId === id)?.title).toContain("Quick question");
  });

  it("simulated ≥10% drop on an exact match → exactly one notification", async () => {
    const id = await capture(null); // exact mode, buy at 17 990 (ph_003)
    expect(inApp()).toHaveLength(0);
    const s = simulatePrice("ph_003", 15000);
    expect(s.affected.map((a) => a.missionId)).toContain(id);
    await rerunAfterPriceChange(s.affected);
    expect(inApp()).toHaveLength(1);
    expect(inApp()[0].body).toContain("15 000 Ft");
    expect(inApp()[0].body).toContain("simulated");
    // same simulation again → nothing new
    const s2 = simulatePrice("ph_003", 15000);
    await rerunAfterPriceChange(s2.affected);
    expect(inApp()).toHaveLength(1);
    expect(getMissionDetail(id)!.exactOffers.find((o) => o.id === "ph_003")?.observationSource).toBe("simulated");
  });

  it("a drop under 10% doesn't notify", async () => {
    await capture(null);
    const s = simulatePrice("ph_003", 17000); // 5.5% below 17 990
    await rerunAfterPriceChange(s.affected);
    expect(inApp()).toHaveLength(0);
  });

  it("paused missions get nothing", async () => {
    const id = await capture(null);
    missionAction(id, { action: "pause" });
    const s = simulatePrice("ph_003", 10000);
    expect(s.affected).toHaveLength(0);
    await rerunAfterPriceChange([{ missionId: id, revision: 1, baseline: 17990 }]);
    expect(inApp()).toHaveLength(0);
  });

  it("sends exactly one Telegram message when configured", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "t";
    process.env.TELEGRAM_CHAT_ID = "c";
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await capture(null);
    const s = simulatePrice("ph_003", 15000);
    await rerunAfterPriceChange(s.affected);
    await rerunAfterPriceChange(simulatePrice("ph_003", 15000).affected);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const tg = listNotifications().filter((x) => x.channel === "telegram");
    expect(tg).toHaveLength(1);
    expect(tg[0].state).toBe("sent");
    expect(getDb().select().from(schema.notifications).all()).toHaveLength(2);
  });
});
