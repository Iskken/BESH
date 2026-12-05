import type { StatusKind, WishlistItem } from "./demo-data";

export const FILTERS = ["all", "priority", "deals", "later", "upcoming"] as const;
export type Filter = (typeof FILTERS)[number];

export const FILTER_LABELS: Record<Filter, string> = {
  all: "All",
  priority: "Priority",
  deals: "Good deals",
  later: "For later",
  upcoming: "Upcoming",
};

export function isFilter(value: unknown): value is Filter {
  return typeof value === "string" && (FILTERS as readonly string[]).includes(value);
}

export const savingsOf = (item: WishlistItem) => Math.max(0, item.savedPrice - item.price);

/** The sections are real categories stored in Lurk (the agent sorts new items into them; you can move them). */
export type Section = Exclude<Filter, "all">;
export const SECTIONS: Section[] = ["priority", "deals", "later", "upcoming"];

export function filterItems(items: WishlistItem[], filter: Filter): WishlistItem[] {
  if (filter === "all") return items;
  const inSection = items.filter((i) => i.bucket === filter);
  // Upcoming reads best soonest first.
  return filter === "upcoming" ? [...inSection].sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999")) : inSection;
}

/** Items with a deadline, soonest first. */
export function upcoming(items: WishlistItem[]): WishlistItem[] {
  return items
    .filter((i) => i.deadline)
    .sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? ""));
}

export function totals(items: WishlistItem[]) {
  return {
    value: items.reduce((sum, i) => sum + i.price, 0),
    savings: items.reduce((sum, i) => sum + savingsOf(i), 0),
  };
}

/**
 * Suggested order only; the user's own order always wins in the wishlist.
 * Priority first, then nearest deadline, then biggest saving. "For later" goes last.
 */
export function suggestOrder(items: WishlistItem[]): WishlistItem[] {
  const rank = (i: WishlistItem) => (i.status === "later" ? 2 : i.priority ? 0 : 1);
  return [...items].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") ||
      savingsOf(b) - savingsOf(a),
  );
}

/** Walks the suggested order and keeps every item that still fits the budget. */
export function pickWithinBudget(items: WishlistItem[], budget: number) {
  let left = budget;
  const picked: WishlistItem[] = [];
  for (const item of suggestOrder(items)) {
    // Items without a known price can't be counted against a budget.
    if (item.status === "later" || item.price <= 0) continue;
    if (item.price <= left) {
      picked.push(item);
      left -= item.price;
    }
  }
  return { picked, spent: budget - left, left };
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2027-02-10" -> "February 10". Parsed by hand so server and browser agree. */
export function formatDay(iso: string): string {
  const [, m, d] = iso.split("-");
  const month = MONTHS[Number(m) - 1];
  return month ? `${month} ${Number(d)}` : iso;
}

/** Whole forints, Hungarian style: 32 990 Ft. */
export function formatPrice(amount: number): string {
  const whole = Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  return `${whole}\u00a0Ft`;
}

export function statusLabel(item: WishlistItem): string {
  const labels: Record<StatusKind, string> = {
    deal: "Better deal found",
    watching: "Watching prices",
    deadline: item.deadline ? `Buy before ${formatDay(item.deadline)}` : "Coming up",
    later: "Saved for later",
    alternative: "Alternative available",
    saved: "Saved",
  };
  return labels[item.status];
}
