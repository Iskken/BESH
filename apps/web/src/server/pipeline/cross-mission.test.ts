import { beforeEach, describe, expect, it } from "vitest";
import { huf } from "@lurk/shared";
import { createCapture } from "../captures";
import { getDb, resetDbForTests, schema } from "../db";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
import { runMission } from "./mission";
import { consolidationMoney, runCrossMission } from "./cross-mission";
import { insightFeedback, listInsights } from "../insights";
import { getMissionDetail, listMissions } from "../views";
import type { LlmAdapter } from "../llm/types";

let n = 0;
async function save(title: string, brand: string, model: string, price: number | null, comment: string) {
  const r = await createCapture({ url: `https://example.invalid/cap-${n}`, title, brand, model, price, currency: "HUF", comment, extraction: {}, idempotencyKey: `xm-key-${n++}` });
  await runMission(r.missionId, r.revision);
  return r.missionId;
}

async function demoTrio() {
  const a = await save("Xiaomi Mi 16-in-1 Electric Precision Screwdriver", "Xiaomi", "Mi 16-in-1 Electric Precision", 19990, "I urgently need to assemble a wardrobe, but this is expensive.");
  const b = await save("Household tool set 40 pieces", "GenericTools", "HT-40", 12990, "I just moved into a new flat and need basic tools.");
  const c = await save("Cordless drill-driver 12V", "VoltWorks", "CD-12", 24990, "I need to drill holes in the wall to hang shelves.");
  return [a, b, c];
}

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
});

describe("consolidation money labels", () => {
  const bundle = { known: huf(32990), missing: [] };
  const prices = [{ title: "a", price: 19990 }, { title: "b", price: 12990 }, { title: "c", price: 24990 }];
  it("unanswered → alternative cost difference, never savings", async () => {
    const m = consolidationMoney(null, prices, bundle);
    expect(m.label).toBe("Alternative cost difference");
    expect(m.difference).toEqual(huf(24980));
  });
  it("yes → potential saving", async () => {
    expect(consolidationMoney("yes", prices, bundle).label).toBe("Potential saving");
  });
  it("no → alternative cost difference", async () => {
    expect(consolidationMoney("no", prices, bundle).label).toBe("Alternative cost difference");
  });
  it("incomplete totals → no difference, list what's missing", async () => {
    const m = consolidationMoney("yes", [{ title: "a", price: null }, { title: "b", price: 100 }], { known: huf(50), missing: ["shipping"] });
    expect(m.difference).toBeNull();
    expect(m.missing).toEqual(["price of a", "bundle shipping"]);
    expect(m.missionsTotal.known).toEqual(huf(100));
  });
});

describe("cross-mission analysis", () => {
  it("wardrobe screwdriver + tool set + drill → one verified overlap via the bundle", async () => {
    const ids = await demoTrio();
    const ins = await listInsights();
    const overlap = ins.find((i) => i.type === "overlap")!;
    expect(overlap).toBeTruthy();
    expect(overlap.verified).toBe(true);
    expect([...overlap.missionIds].sort()).toEqual([...ids].sort());
    expect(overlap.offer?.category).toBe("bundle");
    expect(overlap.money?.label).toBe("Alternative cost difference");
  });

  it("answering the question changes the label; accepting merges into consolidate, counted once", async () => {
    await demoTrio();
    const overlap = (await listInsights()).find((i) => i.type === "overlap")!;
    expect((await insightFeedback(overlap.id, { action: "answer", answer: "yes" })).insight.money?.label).toBe("Potential saving");
    const r = await insightFeedback(overlap.id, { action: "accept" });
    for (const x of r.rerun) await runMission(x.missionId, x.revision);
    for (const id of overlap.missionIds) expect((await getMissionDetail(id))!.recommendation?.type).toBe("consolidate");
    const h = (await listMissions()).headline;
    expect(h.recommended.known).toEqual(huf(32990)); // bundle once, not three times
    expect(h.recommendedMissionCount).toBe(3);
  });

  it("an overlap whose offer doesn't cover every hard requirement is stored unverified and hidden", async () => {
    const ids = await demoTrio();
    const base = fakeAdapter();
    const liar: LlmAdapter = {
      provider: "fake",
      model: "liar",
      generateStructured: async (args) => {
        if (args.schemaName !== "cross_mission") return base.generateStructured(args);
        // ph_021 has no drilling capability, so it can't cover the drill mission.
        return args.schema.parse({ insights: [{ type: "overlap", missionIds: ids, offerId: "ph_021", rationale: "r", assumption: "a", confirmQuestion: null }] });
      },
    };
    setLlm(liar);
    await runCrossMission("usr_default");
    const row = (await (await getDb()).select().from(schema.insights)).find((i) => i.offerId === "ph_021");
    expect(row?.verified).toBe(false);
    expect((await listInsights()).some((i) => i.offer?.id === "ph_021")).toBe(false);
  });

  it("drops insights citing unknown missions or offers", async () => {
    await demoTrio();
    const base = fakeAdapter();
    setLlm({
      provider: "fake",
      model: "liar",
      generateStructured: async (args) =>
        args.schemaName === "cross_mission"
          ? args.schema.parse({ insights: [{ type: "overlap", missionIds: ["mis_nope", "mis_nope2"], offerId: "ph_020", rationale: "r", assumption: "a", confirmQuestion: null }] })
          : base.generateStructured(args),
    });
    await (await getDb()).delete(schema.insights);
    await runCrossMission("usr_default");
    expect((await (await getDb()).select().from(schema.insights))).toHaveLength(0);
  });

  it("dismissed insights are not re-proposed", async () => {
    await demoTrio();
    const overlap = (await listInsights()).find((i) => i.type === "overlap")!;
    await insightFeedback(overlap.id, { action: "dismiss" });
    await runCrossMission("usr_default");
    expect((await listInsights()).filter((i) => i.type === "overlap")).toHaveLength(0);
  });
});
