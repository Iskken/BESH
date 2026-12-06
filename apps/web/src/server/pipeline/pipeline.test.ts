import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createCapture } from "../captures";
import { getDb, resetDbForTests, schema } from "../db";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
import { runMission } from "./mission";
import { getMissionDetail } from "../views";
import { missionAction, missionFeedback, patchMission } from "../missions";
import { DEMO_PRODUCT, SPEC_COMMENTS } from "../demo";
import { checkExplanation } from "../llm/prompts/explain-recommendation";
import type { LlmAdapter } from "../llm/types";

let n = 0;
async function capture(comment: string | null, price = 19990) {
  const r = await createCapture({ ...DEMO_PRODUCT, price, currency: "HUF", comment, extraction: {}, idempotencyKey: `test-key-${n++}` });
  await runMission(r.missionId, r.revision);
  return (await getMissionDetail(r.missionId))!;
}

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
});

describe("mission pipeline (placeholder catalog, fake LLM)", () => {
  it("same product + different comments → different recommendations", async () => {
    const results = [];
    for (const c of SPEC_COMMENTS) results.push(await capture(c));
    const types = results.map((d) => d.recommendation?.type);
    console.log("six comments →", types.join(", "));
    // exploratory → cool-off
    expect(results[2].recommendation).toMatchObject({ type: "wait" });
    expect(results[2].recommendation?.coolOffUntil).toBeTruthy();
    // gift → clarify, mission needs input
    expect(results[3].recommendation?.type).toBe("clarify");
    expect(results[3].mission.state).toBe("needs_input");
    // …and still shows what the stores have, next to the question.
    expect(results[3].exactOffers.length + results[3].alternatives.length).toBeGreaterThan(0);
    // urgent wardrobe + expensive → substitute with a furniture-suitable, cheaper offer
    const wardrobe = results[4];
    expect(wardrobe.recommendation?.type).toBe("substitute");
    const primary = wardrobe.alternatives.find((a) => a.id === wardrobe.recommendation?.primaryOfferId)!;
    expect(primary.capabilities).toContain("use:furniture_assembly");
    expect(primary.capabilities).not.toContain("size:precision");
    expect(new Set(types).size).toBeGreaterThanOrEqual(3);
  });

  it("never recommends a precision kit for furniture assembly", async () => {
    const d = await capture("I urgently need to assemble a wardrobe, but this is expensive.");
    expect(d.alternatives.every((a) => !a.capabilities.includes("size:precision"))).toBe(true);
    expect(d.exactOffers.length).toBeGreaterThan(0);
    expect(d.exactOffers.every((e) => e.unsuitable)).toBe(true);
  });

  it("no comment → exact comparison; buy when the same product is cheaper with known shipping", async () => {
    const d = await capture(null);
    expect(d.intent?.mode).toBe("exact");
    expect(d.alternatives.length).toBeGreaterThan(0); // computed, hidden by the UI in exact mode
    expect(d.recommendation?.type).toBe("buy");
    const p = d.exactOffers.find((e) => e.id === d.recommendation?.primaryOfferId)!;
    expect(p.total.missing).toEqual([]);
    expect(p.total.known.amount).toBeLessThanOrEqual(19990);
  });

  it("answering the gift question re-runs and produces a recommendation", async () => {
    const d = await capture("My friend's birthday is soon; this would be useful.");
    const m = await missionFeedback(d.mission.id, { action: "answer_question", answer: "By 20 December" });
    await runMission(d.mission.id, m.rerun!);
    const after = (await getMissionDetail(d.mission.id))!;
    expect(after.recommendation?.type).not.toBe("clarify");
    expect(after.mission.state).toBe("active");
  });

  it("correcting an inferred requirement re-runs and changes the recommendation", async () => {
    const d = await capture("I don't have a screwdriver. It would be useful.");
    expect(d.recommendation?.type).toBe("buy"); // same product cheaper elsewhere
    const r = await patchMission(d.mission.id, {
      revision: d.mission.revision,
      requirements: [
        { key: "use", value: "furniture_assembly", hard: true },
        { key: "size", value: "standard", hard: true },
      ],
    });
    // the user also says they care about price → opt into alternatives
    await runMission(d.mission.id, r.rerun!);
    const r2 = await missionFeedback(d.mission.id, { action: "opt_in_alternatives" });
    await runMission(d.mission.id, r2.rerun!);
    const after = (await getMissionDetail(d.mission.id))!;
    expect(after.requirements.every((x) => x.source === "user_corrected")).toBe(true);
    expect(after.recommendation?.type).toBe("substitute");
  });

  it("revision guard discards a stale run", async () => {
    const r = await createCapture({ ...DEMO_PRODUCT, price: 19990, currency: "HUF", comment: "x", extraction: {}, idempotencyKey: "stale-key-1" });
    const db = await getDb();
    await db.update(schema.missions).set({ revision: 2 }).where(eq(schema.missions.id, r.missionId));
    await runMission(r.missionId, 1);
    expect((await db.select().from(schema.recommendations))).toHaveLength(0);
  });

  it("revision guard: a correction made while the LLM is thinking wins", async () => {
    const r = await createCapture({ ...DEMO_PRODUCT, price: 19990, currency: "HUF", comment: "Any screwdriver set would be useful at home.", extraction: {}, idempotencyKey: "race-key-1" });
    const base = fakeAdapter();
    const slow: LlmAdapter = {
      provider: "fake",
      model: "slow",
      generateStructured: async (args) => {
        // simulate the user editing mid-run
        await (await getDb()).update(schema.missions).set({ revision: 5 }).where(eq(schema.missions.id, r.missionId));
        return base.generateStructured(args);
      },
    };
    setLlm(slow);
    await runMission(r.missionId, 1);
    expect((await (await getDb()).select().from(schema.recommendations))).toHaveLength(0);
  });

  it("paused missions don't run; rejecting an offer removes it", async () => {
    const d = await capture("I urgently need to assemble a wardrobe, but this is expensive.");
    const primary = d.recommendation!.primaryOfferId!;
    const rr = await missionFeedback(d.mission.id, { action: "reject_offer", offerId: primary });
    await runMission(d.mission.id, rr.rerun!);
    const after = (await getMissionDetail(d.mission.id))!;
    expect(after.alternatives.map((a) => a.id)).not.toContain(primary);

    await missionAction(d.mission.id, { action: "pause" });
    const recs = (await (await getDb()).select().from(schema.recommendations)).length;
    await runMission(d.mission.id, after.mission.revision);
    expect((await (await getDb()).select().from(schema.recommendations)).length).toBe(recs);
  });

  it("not interested → skip", async () => {
    const d = await capture("Any screwdriver set would be useful at home.");
    const r = await missionFeedback(d.mission.id, { action: "not_interested" });
    await runMission(d.mission.id, r.rerun!);
    expect((await getMissionDetail(d.mission.id))!.recommendation?.type).toBe("skip");
  });

  it("an LLM ranking that cites a foreign offer ID falls back to cost order", async () => {
    const base = fakeAdapter();
    setLlm({
      provider: "fake",
      model: "liar",
      generateStructured: async (args) => {
        if (args.schemaName === "rank_candidates") return args.schema.parse({ ranked: [{ offerId: "not-a-real-offer", softFit: 1, tradeoffs: [], unknowns: [] }] });
        return base.generateStructured(args);
      },
    });
    const d = await capture("I urgently need to assemble a wardrobe, but this is expensive.");
    expect(d.recommendation?.fallbackUsed).toContain("ranking");
    expect(d.recommendation?.type).toBe("substitute");
  });
});

describe("explanation post-check", () => {
  const ok = { headline: "Fine", explanation: "This set fits furniture.", assumptions: [] };
  it("rejects prices, savings, URLs and foreign IDs", async () => {
    expect(checkExplanation(ok, new Set(), [])).toBeNull();
    expect(checkExplanation({ ...ok, explanation: "Only 12 990 Ft!" }, new Set(), [])).toContain("price");
    expect(checkExplanation({ ...ok, explanation: "You save 30%" }, new Set(), [])).toContain("saving");
    expect(checkExplanation({ ...ok, explanation: "see https://x" }, new Set(), [])).toContain("URL");
    expect(checkExplanation({ ...ok, explanation: "try ph_009" }, new Set(["ph_001"]), ["ph_001", "ph_009"])).toContain("ph_009");
  });
});
