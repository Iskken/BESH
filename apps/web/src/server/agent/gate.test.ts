import { describe, expect, it } from "vitest";
import { gateWrites, quotesUser, detailsFromUser } from "./gate";
import type { ChatOutput } from "../llm/prompts/agent-chat";

const NOW = Date.parse("2026-12-05T13:00:00Z");
const empty: ChatOutput = { reply: "", remember: [], forget: [], completeReminders: [], preferences: [], priorities: [], addItems: [] };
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
  it("blocks 'add shoes' without details, allows it once the user gives them", () => {
    const vague = gateWrites({ ...empty, addItems: [{ title: "Shoes", comment: "", evidence: "add shoes", details: [] }] }, ctx(["add shoes for me to buy"]));
    expect(vague.allowed.addItems).toHaveLength(0);
    const ok = gateWrites(
      { ...empty, addItems: [{ title: "Running shoes, size 39", comment: "", evidence: "running ones, size 39", details: ["running", "size 39"] }] },
      ctx(["running ones, size 39", "add shoes for me to buy"]),
    );
    expect(ok.allowed.addItems).toHaveLength(1);
  });
  it("blocks invented evidence, invented details and duplicates", () => {
    expect(gateWrites({ ...empty, remember: [mem("fact", "Size M", "I am size M")] }, ctx(["hello there"])).allowed.remember).toHaveLength(0);
    expect(detailsFromUser(["Nike Pegasus"], ["add running shoes size 39"])).toBe(false);
    const dup = gateWrites({ ...empty, addItems: [{ title: "Winter boots, size 42", comment: "", evidence: "winter boots size 42", details: ["size 42"] }] }, ctx(["add winter boots size 42"]));
    expect(dup.rejected[0].why).toMatch(/already/);
  });
  it("reminders need a valid future time", () => {
    const none = gateWrites({ ...empty, remember: [mem("reminder", "Check jacket", "remind me about the jacket")] }, ctx(["remind me about the jacket"]));
    expect(none.rejected[0].why).toMatch(/without a time/);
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
        priorities: [{ missionId: "mis_x", bucket: "urgent", reason: "", evidence: "move it" }],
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
