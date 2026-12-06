import { describe, expect, it } from "vitest";
import { budgetMessage, type BudgetFacts } from "./instant";

const f = (o: Partial<BudgetFacts> = {}): BudgetFacts => ({ itemTitle: "Winter jacket", price: 60000, budget: 150000, otherTotal: 0, otherCount: 0, unknownCount: 0, spentThisMonth: 0, ...o });
const n = (s: string) => s.replace(/[\s  ]/g, " ");

describe("budget warning", () => {
  it("stays quiet under 25% of the budget", () => {
    expect(budgetMessage(f({ price: 37000 }))).toBeNull();
    expect(budgetMessage(f({ budget: 0 }))).toBeNull();
  });
  it("states the share of the budget from data", () => {
    const m = budgetMessage(f())!;
    expect(m.title).toContain("Winter jacket");
    expect(n(m.body)).toContain("40% of your 150 000");
    expect(m.body).toContain("need or a want");
  });
  it("adds the list total of distinct items and counts unknown prices separately (never as 0)", () => {
    const m = budgetMessage(f({ otherTotal: 90000, otherCount: 2, unknownCount: 1 }))!;
    expect(n(m.body)).toContain("2 other items on your list, that's 150 000");
    expect(m.body).toContain("plus 1 without a known price");
  });
  it("mentions what was spent this month and when over budget", () => {
    expect(n(budgetMessage(f({ spentThisMonth: 50000 }))!.body)).toContain("100 000");
    expect(budgetMessage(f({ spentThisMonth: 200000 }))!.body).toContain("over the budget");
    expect(budgetMessage(f({ price: 200000 }))!.body).toContain("more than a whole month's budget");
  });
});
