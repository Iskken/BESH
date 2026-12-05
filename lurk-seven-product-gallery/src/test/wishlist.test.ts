import { describe, expect, it } from "vitest";

import type { WishlistItem } from "@/lib/demo-data";
import { filterItems, formatPrice, statusLabel, totals } from "@/lib/wishlist";

// Test fixtures only (the app itself has no built-in data; it loads from the Lurk app).
const item = (id: string, p: Partial<WishlistItem>): WishlistItem => ({
  id,
  name: id,
  brand: "",
  image: null,
  price: 10000,
  savedPrice: 10000,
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
const items: WishlistItem[] = [
  item("earbuds", { price: 29780, savedPrice: 32990, status: "deal", priority: true, bucket: "priority" }),
  item("lamp", { price: 13990, savedPrice: 14990, status: "deal", bucket: "deals" }),
  item("watch", { price: 139990, savedPrice: 154990, status: "deadline", deadline: "2026-12-20", priority: true, bucket: "upcoming" }),
  item("kindle", { price: 61990, savedPrice: 64990, status: "later", bucket: "later" }),
  item("jacket", { price: 47990, savedPrice: 47990, status: "deadline", deadline: "2027-02-10", bucket: "upcoming" }),
];

describe("wishlist rules", () => {
  it("sums the wishlist value and the savings found", () => {
    expect(totals(items)).toEqual({ value: 293740, savings: 3210 + 1000 + 15000 + 3000 });
  });

  it("sections show the items stored in that section", () => {
    expect(filterItems(items, "deals").map((i) => i.id)).toEqual(["lamp"]);
    expect(filterItems(items, "priority").map((i) => i.id)).toEqual(["earbuds"]);
    expect(filterItems(items, "later").map((i) => i.id)).toEqual(["kindle"]);
  });

  it("Upcoming lists deadlines soonest first", () => {
    expect(filterItems(items, "upcoming").map((i) => i.id)).toEqual(["watch", "jacket"]);
  });

  it("words a deadline as 'Buy before <day>' and formats forints", () => {
    const jacket = items.find((i) => i.id === "jacket");
    expect(jacket && statusLabel(jacket)).toBe("Buy before February 10");
    expect(formatPrice(32990)).toBe("32 990 Ft");
  });
});
