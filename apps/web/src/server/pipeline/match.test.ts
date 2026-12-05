import { describe, expect, it } from "vitest";
import { checkHardRequirements, classifyCandidates, guessCategory, isExactMatch, relatedCategories } from "./match";
import { offer } from "./testkit";

describe("exact match", () => {
  const cap = { brand: "Xiaomi", model: "Mi 16-in-1", gtin: null };
  it("matches normalized brand + model", () => {
    expect(isExactMatch(cap, { brand: "XIAOMI", model: "mi 16 in 1", gtin: null, url: "x" })).toBe(true);
    expect(isExactMatch(cap, { brand: "Xiaomi", model: "Mi 24-in-1", gtin: null, url: "x" })).toBe(false);
  });
  it("matches GTIN ignoring leading zeros", () => {
    expect(isExactMatch({ brand: null, model: null, gtin: "06934177712345" }, { brand: null, model: null, gtin: "6934177712345", url: "x" })).toBe(true);
  });
  it("doesn't match on brand alone", () => {
    expect(isExactMatch({ brand: "Xiaomi", model: null, gtin: null }, { brand: "Xiaomi", model: null, gtin: null, url: "x" })).toBe(false);
  });
});

describe("hard filter", () => {
  const precision = offer({ id: "p", capabilities: ["power:electric", "size:precision", "use:electronics_repair"] });
  const manualSet = offer({ id: "m", capabilities: ["power:manual", "size:standard", "use:furniture_assembly"] });
  const unknownSet = offer({ id: "u", capabilities: ["power:manual"] });

  it("excludes precision kits for furniture assembly (conflict table)", () => {
    expect(checkHardRequirements(precision, [{ key: "use", value: "furniture_assembly" }]).fit).toBe("unsuitable");
  });
  it("passes offers that have the capability", () => {
    expect(checkHardRequirements(manualSet, [{ key: "use", value: "furniture_assembly" }]).fit).toBe("verified");
  });
  it("marks unknown capability as unverified, not excluded", () => {
    const r = checkHardRequirements(unknownSet, [{ key: "use", value: "furniture_assembly" }]);
    expect(r.fit).toBe("unverified");
    expect(r.unverified).toEqual(["use:furniture_assembly"]);
  });
  it("electric required excludes manual-only offers", () => {
    expect(checkHardRequirements(manualSet, [{ key: "power", value: "electric" }]).fit).toBe("unsuitable");
  });
  it("brand requirement compares the offer brand", () => {
    expect(checkHardRequirements({ capabilities: [], brand: "Bosch" }, [{ key: "brand", value: "Xiaomi" }]).fit).toBe("unsuitable");
  });

  it("classify keeps unsuitable exact matches but drops unsuitable alternatives, and drops rejected", () => {
    const exactPrecision = offer({ id: "e", brand: "Xiaomi", model: "M1", capabilities: ["size:precision"] });
    const r = classifyCandidates(
      { brand: "Xiaomi", model: "M1", gtin: null },
      [exactPrecision, precision, manualSet, unknownSet],
      [{ key: "use", value: "furniture_assembly" }],
      new Set(["u"]),
    );
    expect(r.exact.map((c) => [c.offer.id, c.fit])).toEqual([["e", "unsuitable"]]);
    expect(r.alternatives.map((c) => c.offer.id)).toEqual(["m"]);
  });
});

describe("category helpers", () => {
  it("guesses categories from titles", () => {
    expect(guessCategory("Bosch cordless drill 12V")).toBe("drill");
    expect(guessCategory("Xiaomi electric screwdriver")).toBe("screwdriver");
    expect(guessCategory("Household tool set 40 pcs")).toBe("tool_set");
    expect(guessCategory("Something")).toBeNull();
  });
  it("adds drills only for powered needs", () => {
    expect(relatedCategories("screwdriver", [])).not.toContain("drill");
    expect(relatedCategories("screwdriver", ["power:electric"])).toContain("drill");
    // Unknown category fails closed instead of meaning "everything".
    expect(relatedCategories(null, ["power:electric"])).toBeNull();
    expect(relatedCategories("headphones", [])).toBeNull();
    expect(relatedCategories("bundle", [])).toContain("bundle");
  });
});
