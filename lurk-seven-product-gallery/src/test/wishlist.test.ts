import { describe, expect, it } from "vitest";

import { demoItems } from "@/lib/demo-data";
import { filterItems, pickWithinBudget, statusLabel, totals } from "@/lib/wishlist";

describe("wishlist rules", () => {
  it("sums the wishlist value and the savings found", () => {
    expect(totals(demoItems)).toEqual({ value: 3456, savings: 150 });
  });

  it("Good deals shows only items below their saved price", () => {
    expect(filterItems(demoItems, "deals").map((i) => i.id)).toEqual([
      "aria-headphones",
      "piccolo-espresso",
    ]);
  });

  it("Upcoming lists deadlines soonest first", () => {
    expect(filterItems(demoItems, "upcoming").map((i) => i.id)).toEqual([
      "dome-lamp",
      "weekender-bag",
    ]);
  });

  it("never spends more than the budget and skips items saved for later", () => {
    const { picked, spent, left } = pickWithinBudget(demoItems, 300);
    // Both priorities cost under €300; the one with a date on it comes first, the other no longer fits.
    expect(picked.map((i) => i.id)).toEqual(["dome-lamp"]);
    expect(spent).toBe(220);
    expect(left).toBe(80);
    expect(pickWithinBudget(demoItems, 500).picked.map((i) => i.id)).toEqual([
      "dome-lamp",
      "aria-headphones",
    ]);
  });

  it("leaves items without a price out of budget picks", () => {
    const first = demoItems[0];
    if (!first) throw new Error("demo data is empty");
    const unpriced = { ...first, id: "unpriced", price: 0, savedPrice: 0, priority: true };
    const { picked } = pickWithinBudget([unpriced, ...demoItems], 300);
    expect(picked.map((i) => i.id)).not.toContain("unpriced");
  });

  it("words a deadline as 'Buy before <day>'", () => {
    const bag = demoItems.find((i) => i.id === "weekender-bag");
    expect(bag && statusLabel(bag)).toBe("Buy before February 10");
  });
});
