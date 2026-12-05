import { describe, expect, it } from "vitest";
import { SearchSpec } from "./spec";
import { buildQueries, isAccessory, productQueries, productType, relevance, showsType, withExclusions } from "./queries";

const MINUS = "-szíj -tok -fólia -üvegfólia -kijelzővédő -töltőkábel";

describe("productQueries", () => {
  it("identifiers first, then the precise name with accessory exclusions, then the verified stores", () => {
    const q = productQueries({ title: "Garmin Venu 3 okosóra - Fekete (010-02784-01)", brand: "Garmin", gtin: "0753759314743" });
    expect(q[0]).toBe(`"010-02784-01" OR "0753759314743" ${MINUS}`);
    expect(q[1]).toBe(`Garmin Venu 3 Fekete okosóra ${MINUS}`);
    expect(q[2]).toMatch(/^Garmin Venu 3 \(site:emag\.hu OR site:pcx\.hu OR /);
    // Google reads at most ~32 words.
    expect(q[2].split(/\s+/).length).toBeLessThanOrEqual(32);
  });
  it("keeps storage and colour, uses the Hungarian type word, and puts brand specialists first", () => {
    const [name, stores] = productQueries({ title: "iphone 18 pro 256gb burgundy" });
    expect(name).toBe(`Apple iphone 18 pro 256gb burgundy okostelefon ${MINUS}`);
    expect(stores).toMatch(/\(site:oneclick\.hu OR site:iphonemuhely\.hu/);
    expect(productQueries({ title: "Logitech G305 wireless gaming mouse", brand: "Logitech" })[0]).toMatch(/^Logitech G305 egér /);
  });
  it("doesn't exclude the product's own kind: a case search keeps 'tok'", () => {
    expect(productQueries({ title: "Apple iPhone 18 Pro szilikon tok" })[0]).not.toContain("-tok");
  });
});

describe("caller queries", () => {
  it("get accessory exclusions unless they already have minus words", () => {
    expect(withExclusions("Sennheiser Momentum 4 ár", "Sony WH-1000XM5 fejhallgató")).toBe(`Sennheiser Momentum 4 ár ${MINUS}`);
    expect(withExclusions("Bose QC Ultra ár -tok", "Sony WH-1000XM5")).toBe("Bose QC Ultra ár -tok");
    const spec = SearchSpec.parse({ anchor: { title: "Sony WH-1000XM5" }, queries: ["a b", "a  b"] });
    expect(buildQueries(spec)).toEqual([`a b ${MINUS}`]);
  });
});

describe("filters", () => {
  it("product types: a TV isn't headphones; earbuds are", () => {
    const t = productType("Sony WH-1000XM5 fülhallgató")!;
    expect(t.query).toBe("fülhallgató");
    expect(showsType(t, "Sony Bravia 43 4K TV")).toBe(false);
    expect(showsType(t, "BOSE QuietComfort Ultra Open Earbuds")).toBe(true);
    expect(productType("Kerti locsolócső 20 m")).toBeNull();
  });
  it("accessories, unless the product itself is one", () => {
    expect(isAccessory("Szíj Garmin Venu 3 okosórához", "Garmin Venu 3 okosóra")).toBe(true);
    expect(isAccessory("Garmin Venu 3 okosóra fekete szilikon szíjjal", "Garmin Venu 3 okosóra")).toBe(false);
    expect(isAccessory("Spigen tok iPhone 18 Pro", "Apple iPhone 18 Pro tok")).toBe(false);
  });
  it("relevance: query words in the title, identifiers and verified stores count; accessories don't", () => {
    const anchor = { title: "Garmin Venu 3 okosóra (010-02784-01)", brand: "Garmin" };
    const q = "Garmin Venu 3 okosóra ár -szíj";
    const page = relevance({ url: "https://www.aqua.hu/garmin-venu-3-010-02784-01", title: "Garmin Venu 3 okosóra" }, q, anchor);
    const other = relevance({ url: "https://www.shop.hu/garmin-venu-3", title: "Garmin Venu 3 okosóra" }, q, anchor);
    const strap = relevance({ url: "https://www.shop.hu/szij", title: "Szíj Garmin Venu 3 okosórához" }, q, anchor);
    expect(page).toBeGreaterThan(other);
    expect(other).toBeGreaterThan(strap);
    expect(relevance({ url: "https://blog.hu/x", title: "Kerti bútor" }, q, anchor)).toBe(0);
  });
});
