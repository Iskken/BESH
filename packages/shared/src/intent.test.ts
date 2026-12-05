import { describe, expect, it } from "vitest";
import { applyIntentRules, Intent, needsConfirmation, toCapability } from "./index";

const base: Intent = {
  goal: "x",
  intentType: "practical_need",
  mode: "flexible",
  requirements: [],
  urgency: "none",
  deadline: null,
  priceConcern: "none",
  unknowns: [],
  clarifyingQuestion: null,
  assumptions: [],
};

describe("intent rules", () => {
  it("normalises capability values with or without prefix", () => {
    expect(toCapability("power", "electric")).toBe("power:electric");
    expect(toCapability("power", "power:electric")).toBe("power:electric");
    expect(toCapability("power", "nuclear")).toBeNull();
    expect(toCapability("brand", "xiaomi")).toBeNull();
  });

  it("moves out-of-vocabulary capability requirements to unknowns", () => {
    const out = applyIntentRules(
      { ...base, requirements: [{ key: "power", value: "steam", hard: true, source: "stated", confidence: 1 }] },
      { hasComment: true },
    );
    expect(out.requirements).toHaveLength(0);
    expect(out.unknowns[0]).toContain("steam");
  });

  it("keeps free-form keys as-is", () => {
    const out = applyIntentRules(
      { ...base, requirements: [{ key: "brand", value: "Xiaomi", hard: false, source: "stated", confidence: 1 }] },
      { hasComment: true },
    );
    expect(out.requirements[0]).toMatchObject({ key: "brand", value: "Xiaomi" });
  });

  it("downgrades low-confidence inferred hard requirements", () => {
    const out = applyIntentRules(
      {
        ...base,
        requirements: [
          { key: "use", value: "furniture_assembly", hard: true, source: "inferred", confidence: 0.6 },
          { key: "size", value: "standard", hard: true, source: "inferred", confidence: 0.9 },
        ],
      },
      { hasComment: true },
    );
    expect(out.requirements[0].hard).toBe(false);
    expect(out.requirements[1].hard).toBe(true);
    expect(needsConfirmation(out.requirements[1])).toBe(true);
  });

  it("no comment → neutral exact intent with no invented motivation", () => {
    const out = applyIntentRules(
      { ...base, intentType: "gift", requirements: [{ key: "gift", value: "presentable", hard: true, source: "inferred", confidence: 1 }] },
      { hasComment: false },
    );
    expect(out.intentType).toBe("unknown");
    expect(out.mode).toBe("exact");
    expect(out.requirements).toEqual([]);
  });
});
