import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "../db";
import { DEFAULT_USER_ID } from "../db/schema";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
import type { LlmAdapter } from "../llm/types";
import type { PlanInput, PlanOutput } from "../llm/prompts/agent-plan";
import { addUiItem, applyUiAction, uiState } from "../ui/feed";
import { loadContext } from "./context";
import { buildPlan, checkPlan, planInput } from "./plan";

const U = DEFAULT_USER_ID;
/** 13:00 in Budapest: outside quiet hours. */
const NOON = Date.parse("2026-12-07T12:00:00Z");

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
});

/** The saved listing (MediaMarkt 32 990), the same product cheaper at eMAG (28 490 + 1 290) and an alternative. */
async function withOffers(missionId: string) {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, missionId));
  const [c] = await db.select().from(schema.captures).where(eq(schema.captures.id, m!.captureId));
  const offer = (id: string, url: string, title: string, price: number, shipping: number | null) => ({
    o: { id, title, brand: "X", model: "Y", gtin: null, category: "headphones", capabilities: [], specs: {}, retailer: id === "o_saved" ? "MediaMarkt" : id === "o_same" ? "eMAG" : "Alza", url, condition: "new", source: "simulated" as const, imageUrl: null, notes: null },
    obs: { id: `obs_${id}`, offerId: id, price, shipping, inStock: true, observedAt: new Date().toISOString(), source: "simulated" as const, seq: 1 },
  });
  for (const r of [offer("o_saved", c!.url, c!.title, 32990, 0), offer("o_same", "https://emag.test/x", c!.title, 28490, 1290), offer("o_alt", "https://alza.test/z", "Other buds", 21990, 0)]) {
    await db.insert(schema.offers).values(r.o);
    await db.insert(schema.priceObservations).values(r.obs);
  }
  await db.insert(schema.recommendations).values({
    id: `rec_${missionId}`, missionId, missionRevision: 1, type: "wait", primaryOfferId: null, exactOfferIds: ["o_saved", "o_same"], alternativeOfferIds: ["o_alt"],
    headline: "", rationale: "", assumptions: [], ranking: {}, fallbackUsed: [], coolOffUntil: null, createdAt: new Date().toISOString(),
  });
}

function planner(make: (i: PlanInput) => PlanOutput) {
  const seen: PlanInput[] = [];
  const fake = fakeAdapter();
  const adapter: LlmAdapter = {
    provider: "openai",
    model: "test",
    generateStructured: async (args) => {
      if (args.schemaName !== "agent_plan") return fake.generateStructured(args);
      seen.push(args.input as PlanInput);
      return args.schema.parse(make(args.input as PlanInput));
    },
  };
  setLlm(adapter);
  return seen;
}

describe("purchasing plan", () => {
  it("sees every item with its offers, then code keeps decisions to the data", async () => {
    const buds = await addUiItem(U, { name: "Soundcore buds", url: "https://mediamarkt.test/buds", price: 32990, note: "for the gym" });
    const mug = await addUiItem(U, { name: "Mug", note: "" });
    const lamp = await addUiItem(U, { name: "Lamp", note: "new flat" });
    await withOffers(buds);
    const ctx = await loadContext(U);
    const input = planInput(ctx, { monthly: 50000, currency: "HUF" }, [], NOON);
    const b = (input.items as { missionId: string; sameOffers: { offerId: string; belowSavedPrice: boolean | null }[]; alternatives: { offerId: string }[] }[]).find((x) => x.missionId === buds)!;
    expect(b.sameOffers.map((o) => [o.offerId, o.belowSavedPrice])).toEqual([["o_saved", false], ["o_same", true]]);
    expect(b.alternatives.map((o) => o.offerId)).toEqual(["o_alt"]);

    const out = checkPlan(
      {
        headline: "Keep it under 30 000 Ft this month.",
        items: [
          // An alternative decision pointing at a same-product offer is not an alternative: back to watching.
          { missionId: mug, rank: 3, decision: "consider_alternative", buyBy: null, offerId: "o_same", reason: "Cheaper." },
          // buy_now without an offer: code picks the cheapest identical one.
          { missionId: buds, rank: 1, decision: "buy_now", buyBy: null, offerId: null, reason: "Only 28 490 Ft at eMAG!" },
          { missionId: "mis_unknown", rank: 2, decision: "drop", buyBy: null, offerId: null, reason: "x" },
        ],
        insights: [
          { kind: "bundle", text: "Two from the same store.", missionIds: [buds, "mis_unknown"] },
          { kind: "budget", text: "That's 40 000 Ft.", missionIds: [buds] },
        ],
      },
      ctx,
    );
    expect(out.headline).toBe("");
    expect(out.items.map((i) => [i.missionId, i.rank, i.decision])).toEqual([
      [buds, 1, "buy_now"],
      [mug, 2, "wait"],
      [lamp, 3, "wait"],
    ]);
    expect(out.items[0]).toMatchObject({ option: { offerId: "o_same", store: "eMAG", total: 29780 }, price: 29780, reason: "This is a good moment to buy it." });
    expect(out.insights).toEqual([{ kind: "bundle", text: "Two from the same store.", missionIds: [buds] }]);
    // Each option says how it compares with the listing they saved.
    expect(out.items[0]!.option?.vsSaved).toBe(29780 - 32990);
    // Buying at a store that costs more than the cheapest one in stock: code moves it to the cheapest.
    const pricey = checkPlan({ headline: "", items: [{ missionId: buds, rank: 1, decision: "buy_now", buyBy: null, offerId: "o_saved", reason: "Now." }], insights: [] }, ctx);
    expect(pricey.items[0]!.option).toMatchObject({ offerId: "o_same", vsSaved: -3210 });
    const alt = (input.items as { missionId: string; alternatives: { cheaperThanSaved: boolean | null; sameStoreAsSaved: boolean }[] }[]).find((x) => x.missionId === buds)!.alternatives[0]!;
    expect(alt).toMatchObject({ cheaperThanSaved: true, sameStoreAsSaved: false });
  });

  it("builds, computes the money in code, brings a new option once, and reaches the website", async () => {
    const buds = await addUiItem(U, { name: "Soundcore buds", url: "https://mediamarkt.test/buds", price: 32990, note: "for the gym" });
    const gift = await addUiItem(U, { name: "Scarf", price: 9000, note: "for mum", deadline: "2026-12-20" });
    await withOffers(buds);
    await applyUiAction(U, { action: "profile", patch: { monthlyBudget: 50000 } });
    const seen = planner((i) => ({
      headline: "Your gym buds are the one to grab now; mum's scarf can wait a little.",
      items: [
        { missionId: buds, rank: 1, decision: "consider_alternative", buyBy: null, offerId: "o_alt", reason: "These fit the gym just as well and cost less." },
        { missionId: gift, rank: 2, decision: "buy_by", buyBy: "2026-12-17", offerId: null, reason: "A few days before you see her." },
      ],
      insights: i.budget ? [{ kind: "budget", text: "Both fit within your monthly budget.", missionIds: [buds, gift] }] : [],
    }));
    const r = await buildPlan(U, { nowMs: NOON });
    expect(r.rebuilt).toBe(true);
    expect(seen[0]!.budget).toEqual({ monthly: 50000, currency: "HUF" });
    expect(r.plan!.items[0]).toMatchObject({ decision: "consider_alternative", option: { offerId: "o_alt", total: 21990, kind: "alternative" } });
    // Planned this month: the scarf (buy by the 17th, saved at 9 000). The alternative isn't a purchase decision yet.
    expect(r.plan!.money).toMatchObject({ plannedThisMonth: 9000, plannedCount: 1, budget: 50000 });
    expect(r.sent).toBe(1);
    const db = await getDb();
    const notes = await db.select().from(schema.notifications).where(eq(schema.notifications.missionId, buds));
    expect(notes.map((n) => n.title)).toEqual(["A better option for Soundcore buds"]);
    expect(notes[0]!.body).toMatch(/Other buds at Alza: 21\s990\sFt\. That's 11\s000\sFt less than where you saved it\./);
    // Same decision on a rebuild: no second message.
    expect((await buildPlan(U, { force: true, nowMs: NOON + 60_000 })).sent).toBe(0);
    // Nothing changed: no new model call.
    expect((await buildPlan(U, { nowMs: NOON + 3_600_000 })).rebuilt).toBe(false);
    expect(seen).toHaveLength(2);
    const state = await uiState(U);
    expect(state.plan?.headline).toBe("Your gym buds are the one to grab now; mum's scarf can wait a little.");
    expect(state.plan?.items.map((i) => i.missionId)).toEqual([buds, gift]);
  });

  it("stays quiet at night", async () => {
    const buds = await addUiItem(U, { name: "Soundcore buds", url: "https://mediamarkt.test/buds", price: 32990, note: "gym" });
    await withOffers(buds);
    planner(() => ({ headline: "Buy now.", items: [{ missionId: buds, rank: 1, decision: "buy_now", buyBy: null, offerId: "o_same", reason: "Below where you saved it." }], insights: [] }));
    const r = await buildPlan(U, { nowMs: Date.parse("2026-12-07T22:30:00Z") });
    expect(r.rebuilt).toBe(true);
    expect(r.sent).toBe(0);
  });
});
