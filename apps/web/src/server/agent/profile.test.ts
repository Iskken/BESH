import { beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests, schema } from "../db";
import { DEFAULT_USER_ID } from "../db/schema";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
import type { LlmAdapter } from "../llm/types";
import type { ProfileInput, ProfileOutput } from "../llm/prompts/agent-profile";
import { addUiItem, applyUiAction, uiState } from "../ui/feed";
import { loadContext } from "./context";
import { priorityInput } from "./priority";
import { buildProfile, checkProfile, collectFacts, loadAgentProfile, profileLines, rejectProfileStatement } from "./profile";

const U = DEFAULT_USER_ID;

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
});

/** An LLM that answers the profile prompt with `make(input)` and counts its calls. */
function profiler(make: (i: ProfileInput) => ProfileOutput | Error) {
  const seen: ProfileInput[] = [];
  const fake = fakeAdapter();
  const adapter: LlmAdapter = {
    provider: "openai",
    model: "test",
    generateStructured: async (args) => {
      if (args.schemaName !== "agent_profile") return fake.generateStructured(args);
      seen.push(args.input as ProfileInput);
      const out = make(args.input as ProfileInput);
      if (out instanceof Error) throw out;
      return args.schema.parse(out);
    },
  };
  setLlm(adapter);
  return seen;
}

const empty: ProfileOutput = { summary: "", traits: [], brands: { likes: [], avoids: [] }, priceSensitivity: { level: "unknown", evidence: [] }, upcoming: [], openQuestion: null };

describe("checkProfile (code keeps only what the facts support)", () => {
  const ids = new Set(["item:a", "bought:b", "said:c"]);
  it("drops uncited claims, amounts and anything the user rejected; validates dates", () => {
    const out = checkProfile(
      {
        summary: "You buy mid-range tech and wait for drops.",
        traits: [
          { area: "price", statement: "You wait for price drops.", confidence: "high", evidence: ["bought:b", "item:zzz"] },
          { area: "interests", statement: "You love gardening.", confidence: "low", evidence: ["item:nope"] },
          { area: "budget", statement: "You keep things under 20 000 Ft.", confidence: "medium", evidence: ["item:a"] },
          { area: "brands", statement: "You prefer Apple.", confidence: "medium", evidence: ["item:a"] },
          { area: "timing", statement: "You act early.", confidence: "low", evidence: ["b"] },
        ],
        brands: { likes: [{ name: "Sony", evidence: ["said:c"] }, { name: "LG", evidence: [] }], avoids: [] },
        priceSensitivity: { level: "high", evidence: ["bought:b"] },
        upcoming: [
          { what: "Anna's birthday", date: "2026-12-18", evidence: ["said:c"] },
          { what: "A trip", date: "next week", evidence: ["item:a"] },
          { what: "Made up", date: null, evidence: [] },
        ],
        openQuestion: "Who are you buying the headphones for?",
      },
      ids,
      ["You prefer Apple"],
    );
    // A bare ID ("b" for "bought:b") still counts as a citation.
    expect(out.traits.map((t) => t.statement)).toEqual(["You wait for price drops.", "You act early."]);
    expect(out.traits[1]!.evidence).toEqual(["bought:b"]);
    expect(out.traits[0]!.evidence).toEqual(["bought:b"]);
    expect(out.brands.likes.map((b) => b.name)).toEqual(["Sony"]);
    expect(out.upcoming).toEqual([
      { what: "Anna's birthday", date: "2026-12-18", evidence: ["said:c"] },
      { what: "A trip", date: null, evidence: ["item:a"] },
    ]);
    expect(out.priceSensitivity.level).toBe("high");
  });
});

describe("the agent's profile of the user", () => {
  it("reasons over what the user did: saves, notes, purchases, removals, goals, chat", async () => {
    const a = await addUiItem(U, { name: "Sony WH-1000XM5", price: 120000, note: "for the train, noise cancelling" });
    const b = await addUiItem(U, { name: "Garmin Venu 3", price: 150000, note: "birthday gift for Anna" });
    const c = await addUiItem(U, { name: "Cheap mug" });
    await applyUiAction(U, { action: "purchase", id: b, paid: 135000 });
    await applyUiAction(U, { action: "remove", id: c });
    await applyUiAction(U, { action: "goal", goal: { name: "Weekend trip", cost: 140000, currency: "HUF" } });
    const facts = await collectFacts(U);
    const ids = facts.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining([`item:${a}`, `bought:${b}`, `removed:${c}`]));
    expect(ids.some((id) => id.startsWith("goal:"))).toBe(true);
    expect(facts.find((f) => f.id === `bought:${b}`)!.fact).toMatchObject({ priceWhenSaved: 150000, paid: 135000 });
  });

  it("builds once, stores it, feeds sorting; rebuilds only when something changed", async () => {
    const a = await addUiItem(U, { name: "Sony WH-1000XM5", price: 120000, note: "for the train" });
    const seen = profiler((i) => ({
      ...empty,
      summary: "You commute and care about quiet.",
      traits: [{ area: "lifestyle", statement: "You seem to commute by train.", confidence: "medium", evidence: [`item:${a}`] }],
      brands: { likes: [{ name: "Sony", evidence: [`item:${a}`] }], avoids: [] },
      openQuestion: i.facts.length > 1 ? "What else?" : "How long is your commute?",
    }));
    const first = await buildProfile(U);
    expect(first.rebuilt).toBe(true);
    expect((await loadAgentProfile(U))?.traits[0]?.statement).toBe("You seem to commute by train.");
    // Nothing new: no call.
    expect((await buildProfile(U)).rebuilt).toBe(false);
    expect(seen).toHaveLength(1);
    // Sorting sees what the agent learned.
    const lines = priorityInput(await loadContext(U), "all").preferences;
    expect(lines).toEqual(expect.arrayContaining(["You seem to commute by train. (medium)", "likes brand Sony"]));
    // A new save changes the facts: rebuilt after the minimum interval, with the previous profile to refine.
    await addUiItem(U, { name: "Kindle", price: 50000, note: "reading on the train" });
    expect((await buildProfile(U, { nowMs: Date.now() + 25 * 60_000 })).rebuilt).toBe(true);
    expect(seen[1]!.previous?.traits).toEqual(["You seem to commute by train."]);
  });

  it("keeps the old profile when the AI is unavailable", async () => {
    const a = await addUiItem(U, { name: "Sony WH-1000XM5", price: 120000, note: "train" });
    profiler(() => ({ ...empty, summary: "You commute.", traits: [{ area: "lifestyle", statement: "You commute.", confidence: "low", evidence: [`item:${a}`] }] }));
    await buildProfile(U);
    profiler(() => new Error("quota"));
    await addUiItem(U, { name: "Kindle", note: "reading" });
    const r = await buildProfile(U, { force: true });
    expect(r.rebuilt).toBe(false);
    expect(r.profile?.summary).toBe("You commute.");
  });

  it("'Not true' removes a statement now and the agent may never assert it again", async () => {
    const a = await addUiItem(U, { name: "Sony WH-1000XM5", price: 120000, note: "gift" });
    const seen = profiler(() => ({
      ...empty,
      summary: "You buy gifts.",
      traits: [
        { area: "gifts", statement: "You mostly buy for others.", confidence: "medium", evidence: [`item:${a}`] },
        { area: "brands", statement: "You like Sony.", confidence: "low", evidence: [`item:${a}`] },
      ],
    }));
    await buildProfile(U);
    await applyUiAction(U, { action: "profile_reject", statement: "You mostly buy for others." });
    expect((await uiState(U)).profile.agentProfile?.traits.map((t) => t.statement)).toEqual(["You like Sony."]);
    // Next build: the model is told, and code drops it even if the model says it again.
    await buildProfile(U, { force: true });
    expect(seen.at(-1)!.rejected).toEqual(["You mostly buy for others."]);
    expect((await loadAgentProfile(U))?.traits.map((t) => t.statement)).toEqual(["You like Sony."]);
    await rejectProfileStatement(U, "You like Sony.");
    expect(profileLines(await loadAgentProfile(U)).some((l) => l.includes("Sony"))).toBe(false);
  });

  it("the tick builds the profile and passes it to the check-in", async () => {
    const a = await addUiItem(U, { name: "Sony WH-1000XM5", price: 120000, note: "for the train" });
    profiler(() => ({ ...empty, summary: "You commute.", traits: [{ area: "lifestyle", statement: "You commute by train.", confidence: "medium", evidence: [`item:${a}`] }], openQuestion: "How long is your commute?" }));
    const { tick } = await import("./proactive");
    const r = await tick(U);
    expect(r.profile).toBe(true);
    const db = await getDb();
    const stamp = await db.select().from(schema.settings);
    expect(stamp.some((s) => s.key === `agent_profile:${U}`)).toBe(true);
  });
});
