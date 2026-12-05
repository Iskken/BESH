import { describe, expect, it } from "vitest";
import { huf } from "@lurk/shared";
import { decide, isBlockingQuestion, type DecisionInput } from "./decision";
import { cls, offer } from "./testkit";

const base: DecisionInput = {
  blockingQuestion: false,
  intentType: "practical_need",
  urgency: "none",
  mode: "flexible",
  priceConcern: "strong",
  userNotInterested: false,
  mergedByAcceptedInsight: null,
  alternativesOptIn: false,
  originalPrice: huf(20000),
  exact: [],
  alternatives: [],
};
const cheap = cls(offer({ id: "cheap", price: 15000, ship: 990 })); // 15 990 = 20% below 20 000
const exactOk = cls(offer({ id: "ex", price: 18000, ship: 0 }), { exact: true });

describe("decision table", () => {
  it("row 1: blocking question → clarify", () => {
    expect(decide({ ...base, blockingQuestion: true, alternatives: [cheap] }).type).toBe("clarify");
  });
  it("row 2: exploratory + no urgency → wait with 7-day cool-off", () => {
    const now = new Date("2026-12-05T10:00:00Z");
    const d = decide({ ...base, intentType: "exploratory", urgency: "none", now });
    expect(d.type).toBe("wait");
    expect(d.coolOffUntil).toBe("2026-12-12T10:00:00.000Z");
  });
  it("row 3: not interested → skip", () => {
    expect(decide({ ...base, userNotInterested: true, alternatives: [cheap] }).type).toBe("skip");
  });
  it("row 4: merged by accepted insight → consolidate", () => {
    const d = decide({ ...base, mergedByAcceptedInsight: { insightId: "i", offerId: "bundle" }, alternatives: [cheap] });
    expect(d).toMatchObject({ type: "consolidate", primaryOfferId: "bundle" });
  });
  it("row 5: verified alternative ≥20% cheaper with price concern → substitute", () => {
    expect(decide({ ...base, alternatives: [cheap] })).toMatchObject({ type: "substitute", primaryOfferId: "cheap" });
  });
  it("row 5 boundary: 19% cheaper is not enough", () => {
    const c = cls(offer({ id: "c", price: 16200, ship: 0 }));
    expect(decide({ ...base, alternatives: [c] }).type).toBe("wait");
  });
  it("row 5 needs a complete total (unknown shipping is not zero)", () => {
    const c = cls(offer({ id: "c", price: 5000, ship: null }));
    expect(decide({ ...base, alternatives: [c] }).type).toBe("wait");
  });
  it("row 5 never in exact mode", () => {
    expect(decide({ ...base, mode: "exact", alternatives: [cheap] }).type).toBe("wait");
  });
  it("row 5 needs price concern or opt-in", () => {
    expect(decide({ ...base, priceConcern: "none", alternatives: [cheap] }).type).toBe("wait");
    expect(decide({ ...base, priceConcern: "none", alternativesOptIn: true, alternatives: [cheap] }).type).toBe("substitute");
  });
  it("row 5 never picks an unverified alternative", () => {
    expect(decide({ ...base, alternatives: [cls(cheap.offer, { fit: "unverified" })] }).type).toBe("wait");
  });
  it("row 6: exact match at or below original, in stock → buy", () => {
    expect(decide({ ...base, priceConcern: "none", exact: [exactOk] })).toMatchObject({ type: "buy", primaryOfferId: "ex" });
  });
  it("row 6 refuses unknown shipping, out of stock, unsuitable or pricier exact matches", () => {
    const noShip = cls(offer({ id: "a", price: 15000, ship: null }), { exact: true });
    const oos = cls(offer({ id: "b", price: 15000, inStock: false }), { exact: true });
    const unsuitable = cls(offer({ id: "c", price: 15000 }), { exact: true, fit: "unsuitable" });
    const pricier = cls(offer({ id: "d", price: 25000 }), { exact: true });
    expect(decide({ ...base, priceConcern: "none", exact: [noShip, oos, unsuitable, pricier] }).type).toBe("wait");
  });
  it("row 6 needs a known original price", () => {
    expect(decide({ ...base, originalPrice: null, exact: [exactOk] }).type).toBe("wait");
  });
  it("row 7: otherwise wait", () => {
    expect(decide(base)).toMatchObject({ type: "wait", row: 7, coolOffUntil: null });
  });
});

describe("blocking question", () => {
  it("blocks for gifts without a deadline, not otherwise", () => {
    expect(isBlockingQuestion({ clarifyingQuestion: "When?", mode: "flexible", intentType: "gift", deadline: null })).toBe(true);
    expect(isBlockingQuestion({ clarifyingQuestion: "When?", mode: "flexible", intentType: "gift", deadline: "2026-12-20" })).toBe(false);
    expect(isBlockingQuestion({ clarifyingQuestion: "Electric?", mode: "flexible", intentType: "feature_interest", deadline: null })).toBe(false);
    expect(isBlockingQuestion({ clarifyingQuestion: "Electric?", mode: "unclear", intentType: "feature_interest", deadline: null })).toBe(true);
  });
});
