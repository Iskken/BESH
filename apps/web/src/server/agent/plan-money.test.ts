import { describe, expect, it } from "vitest";
import { planMoney, type PlanItem } from "./plan";

const NOW = Date.parse("2026-12-06T10:00:00Z");
const it_ = (o: Partial<PlanItem>): PlanItem => ({ missionId: "m", title: "t", rank: 1, decision: "wait", buyBy: null, reason: "r", option: null, price: null, ...o });

describe("plan money (This month)", () => {
  it("counts a cheaper alternative for an item needed this month; unknown prices are counted apart, never as 0", () => {
    const m = planMoney([
      it_({ decision: "consider_alternative", buyBy: "2026-12-22", price: 21699 }),
      it_({ decision: "buy_by", buyBy: "2026-12-20", price: null }),
      it_({ decision: "consider_alternative", buyBy: null, price: 5000 }),
      it_({ decision: "wait", price: 74749 }),
    ], 100000, NOW);
    expect(m.plannedThisMonth).toBe(21699);
    expect(m.plannedCount).toBe(2);
    expect(m.unknownPrices).toBe(1);
  });
});
