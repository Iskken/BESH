import { describe, expect, it } from "vitest";
import {
  add,
  deliveredTotal,
  format,
  formatTotal,
  huf,
  isComplete,
  percentBelow,
  sub,
  sumKnown,
  sumTotals,
} from "./money";

describe("money", () => {
  it("rejects non-integer forints", () => {
    expect(() => huf(12.5)).toThrow();
    expect(huf(12990)).toEqual({ amount: 12990, currency: "HUF" });
  });

  it("adds and subtracts", () => {
    expect(add(huf(100), huf(250)).amount).toBe(350);
    expect(sub(huf(100), huf(250)).amount).toBe(-150);
  });

  it("formats Hungarian style", () => {
    expect(format(huf(12990))).toBe("12 990 Ft");
    expect(format(huf(990))).toBe("990 Ft");
    expect(format(huf(1234567))).toBe("1 234 567 Ft");
    expect(format(huf(-4500))).toBe("-4 500 Ft");
    expect(format(huf(0))).toBe("0 Ft");
  });

  it("formats unknown as unknown, never 0", () => {
    expect(format(null)).toBe("unknown");
  });

  it("sumKnown counts unknowns instead of adding 0", () => {
    const r = sumKnown([huf(1000), null, huf(500), undefined]);
    expect(r.total.amount).toBe(1500);
    expect(r.unknownCount).toBe(2);
  });

  it("delivered total keeps unknown shipping as missing", () => {
    const t = deliveredTotal(huf(12990), null);
    expect(t.known.amount).toBe(12990);
    expect(t.missing).toEqual(["shipping"]);
    expect(isComplete(t)).toBe(false);
    expect(formatTotal(t)).toBe("12 990 Ft + shipping (unknown)");
  });

  it("delivered total adds known shipping", () => {
    const t = deliveredTotal(huf(12990), huf(1490));
    expect(t).toEqual({ known: huf(14480), missing: [] });
    expect(formatTotal(t)).toBe("14 480 Ft");
  });

  it("free shipping (0) is known, not unknown", () => {
    const t = deliveredTotal(huf(5000), huf(0));
    expect(isComplete(t)).toBe(true);
  });

  it("sumTotals unions missing parts", () => {
    const t = sumTotals([deliveredTotal(huf(100), null), deliveredTotal(huf(200), huf(10))]);
    expect(t.known.amount).toBe(310);
    expect(t.missing).toEqual(["shipping"]);
  });

  it("percentBelow refuses incomplete totals", () => {
    expect(percentBelow(deliveredTotal(huf(8000), null), huf(10000))).toBeNull();
    expect(percentBelow(deliveredTotal(huf(8000), huf(0)), huf(10000))).toBe(20);
    expect(percentBelow(deliveredTotal(huf(12000), huf(0)), huf(10000))).toBe(-20);
  });
});
