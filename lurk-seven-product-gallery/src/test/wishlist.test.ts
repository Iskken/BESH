import { describe, expect, it } from "vitest";

import type { WishlistItem } from "@/lib/demo-data";
import { filterItems, formatPrice, itemOptions, statusLabel, totals } from "@/lib/wishlist";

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

describe("itemOptions (one list of other stores and alternatives, with tags)", () => {
  const offer = (retailer: string, price: number, extra: object = {}) => ({ retailer, price, delivery: "Free delivery", availability: "In stock", url: `https://${retailer}/p`, inStock: true, saved: false, ...extra });
  const alt = (name: string, price: number, extra: object = {}) => ({ name, brand: "B", image: null, price, why: "fits", url: `https://shop.hu/${name}`, retailer: "shop.hu", inStock: true, ...extra });

  it("judges every option against the saved listing: cheaper ones first, best price only if it beats it", () => {
    const options = itemOptions(
      item("x", {
        savedPrice: 100,
        url: "https://alza.hu/p",
        offers: [offer("alza.hu", 100, { saved: true, url: "https://alza.hu/p" }), offer("emag.hu", 95), offer("pcx.hu", 120)],
        alternatives: [alt("Rival A", 110), alt("Rival B", 90)],
      }),
    );
    expect(options.map((o) => [o.store, o.name, o.tags, o.vsSaved])).toEqual([
      ["shop.hu", "Rival B", ["best-price"], -10],
      ["emag.hu", "x", ["same-product"], -5],
      ["pcx.hu", "x", ["same-product"], 20],
      ["shop.hu", "Rival A", ["best-match"], 10],
    ]);
  });

  it("nothing cheaper than the saved listing: no best price, just how much more each costs", () => {
    const options = itemOptions(
      item("x", { savedPrice: 100, url: "https://alza.hu/p", offers: [offer("emag.hu", 130)], alternatives: [alt("Rival", 110)] }),
    );
    expect(options.flatMap((o) => o.tags)).not.toContain("best-price");
    expect(options.map((o) => o.vsSaved)).toEqual([30, 10]);
  });

  it("saved price unknown: the cheapest is 'lowest found', not 'best price'", () => {
    const options = itemOptions(item("x", { savedPrice: 0, offers: [offer("emag.hu", 130)], alternatives: [alt("Rival", 110)] }));
    expect(options[0]).toMatchObject({ name: "Rival", tags: ["lowest-found", "best-match"], vsSaved: null });
  });

  it("tags an alternative sold by the store they saved it from", () => {
    const options = itemOptions(item("x", { savedPrice: 100, url: "https://www.alza.hu/p", alternatives: [alt("Rival", 90, { url: "https://alza.hu/r", retailer: "alza.hu" })] }));
    expect(options[0]!.tags).toEqual(["best-price", "best-match", "same-store"]);
  });

  it("an out-of-stock option is never best price", () => {
    const options = itemOptions(item("x", { savedPrice: 100, offers: [offer("emag.hu", 50, { inStock: false })], alternatives: [alt("Rival", 80)] }));
    expect(options.find((o) => o.store === "emag.hu")!.tags).toEqual(["same-product", "out-of-stock"]);
    expect(options[0]).toMatchObject({ name: "Rival", tags: ["best-price", "best-match"] });
  });
});
