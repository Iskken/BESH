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
  return filter === "upcoming"
    ? [...inSection].sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"))
    : inSection;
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
/** Whole units of the currency: forints as "12 000 Ft", others the usual way ("$105", "€40"). */
export function formatPrice(amount: number, currency = "HUF"): string {
  if (currency !== "HUF") {
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
        minimumFractionDigits: 0,
      }).format(Math.round(amount));
    } catch {
      return `${Math.round(amount)} ${currency}`;
    }
  }
  const whole = Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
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
    bought: item.purchase
      ? `Bought for ${formatPrice(item.purchase.paid, item.currency)}`
      : "Bought",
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

export type OptionTag =
  | "best-price"
  | "lowest-found"
  | "best-match"
  | "same-product"
  | "same-store"
  | "out-of-stock";

/** One card in the item's options: the same product at another store, or an alternative. */
export interface ItemOption {
  key: string;
  kind: "same" | "alternative";
  name: string;
  brand: string;
  store: string;
  image: string | null;
  url: string | null;
  price: number;
  /** Delivery for the same product; the reason for an alternative. */
  detail: string;
  /** Price minus the saved listing's price (negative = cheaper), when both are known. */
  vsSaved: number | null;
  tags: OptionTag[];
}

/**
 * Other stores' listings of the same product and the alternatives, as one list, judged against the listing the
 * user saved (where they found it, at the price they saw). Tags are computed here from the prices and stock read
 * on the store pages:
 * - "best price": the cheapest in-stock option, and only when it costs less than the saved listing;
 * - "lowest found": the cheapest in-stock option when the saved listing's price isn't known (nothing to beat);
 * - "best match": the agent's top-ranked alternative; "same store": sold where they saved it.
 * The saved listing itself isn't repeated. Order: options cheaper than the saved listing first (cheapest first),
 * then the same product elsewhere by price, then alternatives in the agent's order.
 */
export function itemOptions(item: WishlistItem): ItemOption[] {
  const basis = item.savedPrice > 0 ? item.savedPrice : null;
  const home = siteOf(item.url);
  const vs = (price: number) => (basis != null && price > 0 ? price - basis : null);
  const sameStore = (url: string | null | undefined) =>
    home && siteOf(url) === home ? (["same-store"] as const) : [];
  const same: ItemOption[] = item.offers
    .filter((o) => !o.saved && !(item.url && o.url === item.url))
    .map((o, i) => ({
      key: `same:${o.url ?? o.retailer}:${i}`,
      kind: "same" as const,
      name: o.name ?? item.name,
      brand: item.brand,
      store: o.retailer,
      image: o.image ?? item.image,
      url: o.url ?? null,
      price: o.price,
      detail: `${o.delivery} · ${o.availability}`,
      vsSaved: vs(o.price),
      tags: ["same-product" as const, ...(o.inStock === false ? (["out-of-stock"] as const) : [])],
    }))
    .sort((a, b) => a.price - b.price);
  const alts: ItemOption[] = item.alternatives.map((a, i) => ({
    key: `alt:${a.url ?? a.name}:${i}`,
    kind: "alternative" as const,
    name: a.name,
    brand: a.brand,
    store: a.retailer ?? "",
    image: a.image,
    url: a.url ?? null,
    price: a.price,
    detail: a.why,
    vsSaved: vs(a.price),
    tags: [
      ...(i === 0 ? (["best-match"] as const) : []),
      ...sameStore(a.url),
      ...(a.inStock === false ? (["out-of-stock"] as const) : []),
    ],
  }));
  const all = [...same, ...alts];
  const priced = all.filter((o) => o.price > 0 && !o.tags.includes("out-of-stock"));
  const cheapest = priced.length ? priced.reduce((m, o) => (o.price < m.price ? o : m)) : null;
  if (cheapest && basis == null) cheapest.tags = ["lowest-found", ...cheapest.tags];
  else if (cheapest && cheapest.price < basis!) cheapest.tags = ["best-price", ...cheapest.tags];
  const cheaper = all
    .filter((o) => o.vsSaved != null && o.vsSaved < 0 && !o.tags.includes("out-of-stock"))
    .sort((a, b) => a.price - b.price);
  if (cheapest && basis == null) return [cheapest, ...all.filter((o) => o !== cheapest)];
  return [...cheaper, ...all.filter((o) => !cheaper.includes(o))];
}
