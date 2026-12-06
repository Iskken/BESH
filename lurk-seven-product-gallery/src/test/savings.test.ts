import { beforeEach, describe, expect, it } from "vitest";

import { demoCall, setDemo } from "@/lib/demo-api";
import { emptySavings, type Purchase, type SavingsState, type WishlistItem } from "@/lib/demo-data";
import { nudgeFor, tomorrow } from "@/lib/nudges";
import { barShares, formatPercent, purchaseMessage, savingsTotals } from "@/lib/savings";

const purchase = (
  id: string,
  saved: number | null,
  paid: number,
  currency: string | null = "USD",
  at = "2026-12-01T00:00:00Z",
): Purchase => ({
  id,
  name: id,
  priceWhenSaved: saved,
  currency,
  paid,
  at,
});

describe("savings totals", () => {
  it("adds saved prices and paid amounts, with the percent from the same totals", () => {
    const [t] = savingsTotals([
      purchase("a", 120, 100),
      purchase("b", 180, 145),
      purchase("c", 300, 250),
    ]);
    expect(t).toMatchObject({
      currency: "USD",
      atSavedPrices: 600,
      paid: 495,
      saved: 105,
      purchases: 3,
    });
    expect(formatPercent(t!.percent)).toBe("17.5%");
    expect(barShares(t!)).toEqual({ paid: 0.825, saved: 0.175 });
  });

  it("keeps currencies apart and skips purchases with no comparable saved price", () => {
    const totals = savingsTotals([
      purchase("a", 120, 100),
      purchase("b", 50_000, 40_000, "HUF"),
      purchase("c", null, 90),
      purchase("d", 100, 80, null),
    ]);
    expect(totals.map((t) => [t.currency, t.saved])).toEqual([
      ["HUF", 10_000],
      ["USD", 20],
    ]);
  });

  it("counts each item once (the latest confirmation)", () => {
    const [t] = savingsTotals([
      purchase("a", 480, 450, "USD", "2026-12-01T00:00:00Z"),
      purchase("a", 480, 430, "USD", "2026-12-02T00:00:00Z"),
    ]);
    expect(t).toMatchObject({ paid: 430, saved: 50, purchases: 1 });
  });

  it("says so honestly when the user paid more, and keeps the bar in bounds", () => {
    const [t] = savingsTotals([purchase("a", 100, 112)]);
    expect(t!.saved).toBe(-12);
    expect(barShares(t!)).toEqual({ paid: 1, saved: 0 });
    expect(purchaseMessage("the lamp", 100, 112, "USD")).toBe(
      "You paid $12 more than the saved price for the lamp.",
    );
    expect(purchaseMessage("those headphones", 120, 100, "USD")).toBe(
      "You saved $20 on those headphones.",
    );
    expect(purchaseMessage("the lamp", null, 50, "USD")).toMatch(/isn't counted/);
  });
});

const NOW = new Date("2026-12-06T12:00:00");
const chair = (p: Partial<WishlistItem> = {}): WishlistItem => ({
  id: "chair",
  name: "Lounge chair",
  brand: "",
  image: null,
  price: 480,
  savedPrice: 480,
  priceWhenSaved: 480,
  currency: "USD",
  savedAt: "2026-12-06T10:00:00",
  note: "",
  status: "saved",
  priority: false,
  timing: "",
  recommendation: { title: "", reasoning: "" },
  offers: [],
  alternatives: [],
  history: [],
  ...p,
});
const trip = (cost: number | null, currency = "USD"): SavingsState => ({
  ...emptySavings,
  goals: [{ id: "g", name: "Weekend trip", cost, currency }],
});

describe("nudges", () => {
  it("compares with a close goal in the same currency", () => {
    expect(nudgeFor(chair(), trip(450), NOW)?.text).toBe(
      "This lounge chair is $480. Your weekend trip budget is $450. Which would you rather put the money toward?",
    );
  });

  it("falls back to the recently-saved nudge when the goal isn't close or is in another currency", () => {
    for (const s of [trip(800), trip(450, "EUR"), trip(null)]) {
      const n = nudgeFor(chair(), s, NOW);
      expect(n?.kind).toBe("recent");
      expect(n?.text).toBe("You just saved this $480 lounge chair. Want to revisit it tomorrow?");
      expect(n?.offerGoal).toBe(false);
    }
  });

  it("offers to add a goal only to users without one who haven't skipped", () => {
    expect(nudgeFor(chair(), emptySavings, NOW)?.offerGoal).toBe(true);
    expect(nudgeFor(chair(), { ...emptySavings, goalPromptSkipped: true }, NOW)?.offerGoal).toBe(
      false,
    );
  });

  it("puts a reached target first", () => {
    const n = nudgeFor(
      chair({ price: 100, targetPrice: 100, url: "https://x.test/p" }),
      trip(100),
      NOW,
    );
    expect(n).toMatchObject({
      kind: "target",
      action: { type: "view_offer", url: "https://x.test/p" },
    });
    expect(n?.text).toBe("You wanted this lounge chair at $100 or less. It just hit $100.");
  });

  it("names delivery only when both prices include it", () => {
    const saved = {
      retailer: "a",
      price: 500,
      delivery: "",
      availability: "",
      saved: true,
      itemPrice: 480,
      verified: true,
    };
    const other = {
      retailer: "b",
      price: 470,
      delivery: "",
      availability: "",
      itemPrice: 460,
      verified: true,
    };
    const both = chair({
      offers: [
        { ...saved, shipping: 20 },
        { ...other, shipping: 10 },
      ],
    });
    expect(nudgeFor(both, emptySavings, NOW)?.text).toBe(
      "Same model, $30 less, including delivery.",
    );
    const one = chair({
      offers: [
        { ...saved, shipping: null },
        { ...other, shipping: 10 },
      ],
    });
    expect(nudgeFor(one, emptySavings, NOW)?.text).toBe("Same model, $20 less.");
    const unverified = chair({
      offers: [
        { ...saved, shipping: null },
        { ...other, verified: false },
      ],
    });
    expect(nudgeFor(unverified, emptySavings, NOW)?.kind).toBe("recent");
  });

  it("stays quiet for cheap, old, bought, snoozed or dismissed items", () => {
    expect(nudgeFor(chair({ price: 40 }), emptySavings, NOW)).toBeNull();
    expect(nudgeFor(chair({ savedAt: "2026-11-01T00:00:00" }), emptySavings, NOW)).toBeNull();
    expect(nudgeFor(chair({ purchase: { paid: 430, at: "" } }), trip(450), NOW)).toBeNull();
    expect(
      nudgeFor(chair(), { ...trip(450), snoozed: { chair: tomorrow(NOW).toISOString() } }, NOW),
    ).toBeNull();
    // Dismissing the goal nudge also quiets the gentler one below it.
    expect(nudgeFor(chair(), { ...trip(450), dismissed: { chair: ["goal"] } }, NOW)).toBeNull();
    // A snooze ends the next day.
    const later = new Date(tomorrow(NOW).getTime() + 1000);
    expect(
      nudgeFor(chair(), { ...trip(450), snoozed: { chair: tomorrow(NOW).toISOString() } }, later)
        ?.kind,
    ).toBe("goal");
  });
});

type DemoState = { items: WishlistItem[]; purchases: Purchase[]; savings: SavingsState };
const act = (body: object) => demoCall("/api/ui/actions", body) as DemoState;
const saved = (s: DemoState) => savingsTotals(s.purchases)[0]!;

describe("the demo, through the wishlist's actions", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setDemo(true);
  });

  it("plays the scenario from the spec", () => {
    let s = demoCall("/api/ui/state") as DemoState;
    expect(saved(s)).toMatchObject({ saved: 105, paid: 495, atSavedPrices: 600 });
    expect(formatPercent(saved(s).percent)).toBe("17.5%");
    const chairOf = (st: DemoState) => st.items.find((i) => i.id === "demo_chair")!;
    expect(nudgeFor(chairOf(s), s.savings, new Date())?.kind).toBe("goal");

    s = act({
      action: "goal",
      goal: { id: "goal_trip", name: "Weekend trip", cost: 800, currency: "USD" },
    });
    expect(nudgeFor(chairOf(s), s.savings, new Date())?.kind).toBe("recent");
    s = act({
      action: "goal",
      goal: { id: "goal_trip", name: "Weekend trip", cost: 450, currency: "USD" },
    });
    expect(nudgeFor(chairOf(s), s.savings, new Date())?.kind).toBe("goal");

    s = act({
      action: "nudge_snooze",
      id: "demo_chair",
      until: tomorrow(new Date()).toISOString(),
    });
    expect(nudgeFor(chairOf(s), s.savings, new Date())).toBeNull();
    s = act({ action: "goal_prompt_skip" });
    expect(saved(s).saved).toBe(105);

    s = act({ action: "purchase", id: "demo_chair", paid: 430 });
    expect(saved(s).saved).toBe(155);
    s = act({ action: "purchase", id: "demo_chair", paid: 430 });
    expect(saved(s)).toMatchObject({ saved: 155, purchases: 4 });

    // Removing a bought item from the list keeps its purchase in the savings.
    s = act({ action: "remove", id: "demo_jacket" });
    expect(s.items.some((i) => i.id === "demo_jacket")).toBe(false);
    expect(saved(s).saved).toBe(155);

    s = act({ action: "goal_remove", goalId: "goal_trip" });
    expect(s.savings.goals).toEqual([]);
  });

  it("answers as a separate demo account", () => {
    expect(demoCall("/api/ui/state")).toMatchObject({ userId: "demo" });
  });
});
