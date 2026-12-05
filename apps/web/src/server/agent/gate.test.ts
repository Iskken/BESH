import { describe, expect, it } from "vitest";
import { gateWrites, quotesUser, detailsFromUser } from "./gate";
import { ChatOutput } from "../llm/prompts/agent-chat";

const NOW = Date.parse("2026-12-05T13:00:00Z");
const empty: ChatOutput = { reply: "", showItems: [], remember: [], forget: [], completeReminders: [], preferences: [], priorities: [], addItems: [], removeItems: [], editItems: [] };
const ctx = (userTexts: string[]) => ({ userTexts, nowMs: NOW, memoryIds: new Set(["mem_1"]), missionIds: new Set(["mis_1"]), wishlistTitles: ["Winter boots, size 42"] });
const mem = (kind: "fact" | "goal" | "reminder", content: string, evidence: string, details: string[] = [], remindAt: string | null = null) => ({
  kind, content, evidence, details, remindAt, missionId: null,
});

describe("chat write gate (allow-list)", () => {
  it("blocks a vague want: no detail the user stated", () => {
    const r = gateWrites({ ...empty, remember: [mem("goal", "New shoes", "I want new shoes", ["comfortable"])] }, ctx(["I want new shoes"]));
    expect(r.allowed.remember).toHaveLength(0);
    expect(r.rejected[0].why).toMatch(/concrete detail/);
  });
  it("wishlist edits need the user's words and real items", () => {
    const r = gateWrites(
      {
        ...empty,
        addItems: [{ title: "Running shoes", comment: "", evidence: "add running shoes" }, { title: "Winter boots, size 42", comment: "", evidence: "add boots" }],
        removeItems: [{ missionId: "mis_1", evidence: "delete the lamp" }, { missionId: "mis_x", evidence: "delete the lamp" }],
        editItems: [{ missionId: "mis_1", title: null, note: null, deadline: "Jan 10", evidence: "delete the lamp" }],
      },
      ctx(["add running shoes and delete the lamp"]),
    );
    expect(r.allowed.addItems.map((a) => a.title)).toEqual(["Running shoes"]); // boots: not quoted, and already listed
    expect(r.allowed.removeItems.map((x) => x.missionId)).toEqual(["mis_1"]);
    expect(r.allowed.editItems).toHaveLength(0); // bad date format
  });
  it("blocks invented evidence and invented details", () => {
    expect(gateWrites({ ...empty, remember: [mem("fact", "Size M", "I am size M")] }, ctx(["hello there"])).allowed.remember).toHaveLength(0);
    expect(detailsFromUser(["Nike Pegasus"], ["I want running shoes size 39"])).toBe(false);
    expect(gateWrites({ ...empty, remember: [mem("goal", "Running shoes", "running shoes size 39", ["running", "size 39"])] }, ctx(["I want running shoes size 39"])).allowed.remember).toHaveLength(1);
  });
  it("reminders need a valid future time", () => {
    const none = gateWrites({ ...empty, remember: [mem("reminder", "Check jacket", "remind me about the jacket")] }, ctx(["remind me about the jacket"]));
    expect(none.rejected[0].why).toMatch(/without a time/);
    // The agent may set a reminder on its own judgement (no quote needed), but only one per turn.
    const own = gateWrites(
      { ...empty, remember: [mem("reminder", "Order mom's gift", "", [], "2026-12-15T18:00:00+01:00"), mem("reminder", "Another", "", [], "2026-12-16T18:00:00+01:00")] },
      ctx(["mom's birthday is on the 20th"]),
    );
    expect(own.allowed.remember).toHaveLength(1);
    expect(own.rejected[0].why).toMatch(/one new reminder/);
    const past = gateWrites({ ...empty, remember: [mem("reminder", "Check jacket", "remind me", [], "2026-12-01T18:00:00+01:00")] }, ctx(["remind me yesterday"]));
    expect(past.allowed.remember).toHaveLength(0);
    const ok = gateWrites({ ...empty, remember: [mem("reminder", "Check jacket", "Friday evening", [], "2026-12-11T18:00:00+01:00")] }, ctx(["remind me Friday evening to check the jacket"]));
    expect(ok.allowed.remember).toHaveLength(1);
  });
  it("only touches ids that exist, and clamps explicit preferences", () => {
    const r = gateWrites(
      {
        ...empty,
        forget: ["mem_1", "mem_x"],
        priorities: [{ missionId: "mis_x", bucket: "priority", reason: "", evidence: "move it" }],
        preferences: [{ key: "condition", value: "refurbished", direction: "avoids", strength: 0.2, evidence: "I never buy refurbished" }],
      },
      ctx(["I never buy refurbished, move it"]),
    );
    expect(r.allowed.forget).toEqual(["mem_1"]);
    expect(r.allowed.priorities).toHaveLength(0);
    expect(r.allowed.preferences[0].strength).toBe(0.6);
  });
  it("matches evidence across case, punctuation and accents-preserving Hungarian", () => {
    expect(quotesUser("Dec 20-ig meg kell érkeznie", ["Karácsonyi ajándék apának. Dec 20-ig meg kell érkeznie!"])).toBe(true);
    expect(quotesUser("x", ["x"])).toBe(false);
  });
});
