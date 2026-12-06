import { describe, expect, it } from "vitest";
import { plausiblePrice, readingOf } from "./store";

describe("plausible prices", () => {
  it("a placeholder like 9 999 999 999 is no price (it would overflow the column and fail the item)", () => {
    expect(plausiblePrice(32990)).toBe(true);
    expect(plausiblePrice(999_999_999)).toBe(true);
    for (const n of [9_999_999_999, 0, -5, 12.5, null]) expect(plausiblePrice(n)).toBe(false);
    expect(readingOf({ price: 9_999_999_999, shipping: null, availability: "in_stock" })).toBeNull();
    expect(readingOf({ price: 32990, shipping: 0, availability: "in_stock" })).toEqual({ price: 32990, shipping: 0, inStock: true });
  });
});
