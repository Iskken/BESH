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

/** "https://www.hasznaltauto.hu/…" -> "hasznaltauto.hu" (null when there's no usable link). */
export function siteOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
