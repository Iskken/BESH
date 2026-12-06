import type { Goal, NudgeKind, SavingsState, WishlistItem } from "./demo-data";
import { formatPrice } from "./wishlist";

/** The thresholds behind the nudges, in one place. Amounts are whole units of each currency. */
export const NUDGE_CONFIG = {
  /** An item counts as higher-priced from this price on (per currency; others use `default`). */
  higherPrice: { HUF: 100_000, USD: 300, EUR: 300, GBP: 250, default: 300 } as Record<
    string,
    number
  >,
  /** "Recently saved": within this many days. */
  recentDays: 3,
  /** A goal is comparable when item price and goal cost are within this share of the larger one. */
  goalCloseness: 0.25,
  /** A cheaper offer must save at least this much (per currency) and this share of the price. */
  minCheaper: { HUF: 1_000, USD: 5, EUR: 5, GBP: 5, default: 5 } as Record<string, number>,
  minCheaperShare: 0.02,
};

/** Priority order: the first that applies is the item's one nudge. */
export const NUDGE_ORDER: NudgeKind[] = ["target", "cheaper", "goal", "recent"];

export type NudgeAction =
  { type: "view_offer"; url: string | null } | { type: "compare" } | { type: "revisit" };

export interface Nudge {
  itemId: string;
  kind: NudgeKind;
  text: string;
  action: NudgeAction;
  /** Offer the user a way to add a goal (no goals yet, prompt not skipped). */
  offerGoal: boolean;
}

const pick = (table: Record<string, number>, currency: string): number =>
  table[currency] ?? table["default"] ?? 0;

export const isHigherPriced = (item: WishlistItem) =>
  item.price > 0 && item.price >= pick(NUDGE_CONFIG.higherPrice, item.currency ?? "HUF");

/** "This chair", "This SAMSUNG washer": lower-case the first letter only for ordinary words. */
function itemName(name: string): string {
  const n = name.trim();
  return /^[A-Z][a-z]/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n;
}

/** Next local midnight: "until tomorrow". */
export function tomorrow(now: Date): Date {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d;
}

/** The goal closest in cost to the item, if it's meaningfully close and in the same currency. */
export function comparableGoal(item: WishlistItem, goals: Goal[]): Goal | null {
  const currency = item.currency ?? "HUF";
  let best: Goal | null = null;
  for (const g of goals) {
    if (g.cost == null || g.cost <= 0 || g.currency !== currency) continue;
    const gap = Math.abs(item.price - g.cost) / Math.max(item.price, g.cost);
    if (gap > NUDGE_CONFIG.goalCloseness) continue;
    if (!best || Math.abs(item.price - g.cost) < Math.abs(item.price - best.cost!)) best = g;
  }
  return best;
}

/** A verified offer of the same model and variant that is clearly cheaper than the saved listing. */
function cheaperOffer(item: WishlistItem): { diff: number; withDelivery: boolean } | null {
  const saved = item.offers.find((o) => o.saved);
  if (!saved || saved.itemPrice == null) return null;
  const currency = item.currency ?? "HUF";
  let best: { diff: number; withDelivery: boolean } | null = null;
  for (const o of item.offers) {
    if (o.saved || !o.verified || o.inStock === false || o.itemPrice == null) continue;
    // Same basis: totals only when both prices include a known delivery cost; otherwise item prices.
    const withDelivery = saved.shipping != null && o.shipping != null;
    const base = withDelivery ? saved.itemPrice + saved.shipping! : saved.itemPrice;
    const theirs = withDelivery ? o.itemPrice + o.shipping! : o.itemPrice;
    const diff = base - theirs;
    if (
      diff < pick(NUDGE_CONFIG.minCheaper, currency) ||
      diff < base * NUDGE_CONFIG.minCheaperShare
    )
      continue;
    if (!best || diff > best.diff) best = { diff, withDelivery };
  }
  return best;
}

/** At most one nudge for an item, from facts on the item (rules in NUDGE_ORDER), or null. */
export function nudgeFor(item: WishlistItem, s: SavingsState, now: Date): Nudge | null {
  if (item.purchase || item.status === "bought" || item.price <= 0) return null;
  const until = s.snoozed[item.id];
  if (until && Date.parse(until) > now.getTime()) return null;
  // Dismissing a nudge also quiets the gentler ones below it for this item.
  const dismissed = s.dismissed[item.id] ?? [];
  const firstDismissed = Math.min(
    ...dismissed.map((k) => NUDGE_ORDER.indexOf(k)).filter((n) => n >= 0),
    NUDGE_ORDER.length,
  );
  const allowed = (k: NudgeKind) => NUDGE_ORDER.indexOf(k) < firstDismissed;
  const currency = item.currency ?? "HUF";
  const money = (n: number) => formatPrice(n, currency);
  const make = (kind: NudgeKind, text: string, action: NudgeAction, offerGoal = false): Nudge => ({
    itemId: item.id,
    kind,
    text,
    action,
    offerGoal,
  });

  if (
    allowed("target") &&
    item.targetPrice != null &&
    item.targetPrice > 0 &&
    item.price <= item.targetPrice
  ) {
    const best = [...item.offers]
      .filter((o) => o.inStock !== false && o.url && o.price <= item.targetPrice!)
      .sort((a, b) => a.price - b.price)[0];
    return make(
      "target",
      `You wanted this ${itemName(item.name)} at ${money(item.targetPrice)} or less. It just hit ${money(item.price)}.`,
      { type: "view_offer", url: best?.url ?? item.url ?? null },
    );
  }

  if (allowed("cheaper")) {
    const c = cheaperOffer(item);
    if (c)
      return make(
        "cheaper",
        `Same model, ${money(c.diff)} less${c.withDelivery ? ", including delivery" : ""}.`,
        { type: "compare" },
      );
  }

  if (!isHigherPriced(item)) return null;

  const goal = allowed("goal") ? comparableGoal(item, s.goals) : null;
  if (goal)
    return make(
      "goal",
      `This ${itemName(item.name)} is ${money(item.price)}. Your ${itemName(goal.name)} budget is ${money(goal.cost!)}. Which would you rather put the money toward?`,
      { type: "revisit" },
    );

  const savedAt = item.savedAt ? Date.parse(item.savedAt) : NaN;
  const recent = now.getTime() - savedAt <= NUDGE_CONFIG.recentDays * 86_400_000;
  if (allowed("recent") && recent)
    return make(
      "recent",
      `You just saved this ${money(item.price)} ${itemName(item.name)}. Want to revisit it tomorrow?`,
      { type: "revisit" },
      s.goals.length === 0 && !s.goalPromptSkipped,
    );
  return null;
}
