import { describe, expect, it } from "vitest";
import { SearchSpec } from "./spec";
import { buildQueries, fallbackQueries, isExcluded, looksLike, relevance } from "./queries";

describe("fallbackQueries (no agent plan)", () => {
  it("identifiers first, then the name, then the name on the verified stores", () => {
    const q = fallbackQueries({ title: "Garmin Venu 3 okosóra - Fekete (010-02784-01)", brand: "Garmin", gtin: "0753759314743" });
    expect(q[0]).toBe(`"010-02784-01" OR "0753759314743"`);
    expect(q[1]).toBe("Garmin Venu 3");
    expect(q[2]).toMatch(/^Garmin Venu 3 \(site:emag\.hu OR /);
    expect(q[2].split(/\s+/).length).toBeLessThanOrEqual(32);
  });
  it("adds no minus words or product words of its own", () => {
    expect(fallbackQueries({ title: "iphone 18 pro 256gb burgundy" }).join(" ")).not.toMatch(/(^|\s)-\S|okostelefon/);
  });
});

describe("the agent's queries and words", () => {
  it("queries are run as the agent wrote them (deduplicated)", () => {
    const spec = SearchSpec.parse({ anchor: { title: "Sony WH-1000XM5" }, queries: ["Sennheiser Momentum 4 fejhallgató -tok", "Sennheiser  Momentum 4 fejhallgató -tok"] });
    expect(buildQueries(spec)).toEqual(["Sennheiser Momentum 4 fejhallgató -tok"]);
  });
  it("exclude words match whole words, and never a word the saved product's own title has", () => {
    expect(isExcluded("Szíj Garmin Venu 3 okosórához", "Garmin Venu 3 okosóra", ["szíj"])).toBe(true);
    expect(isExcluded("Garmin Venu 3 okosóra fekete szilikon szíjjal", "Garmin Venu 3 okosóra", ["szíj"])).toBe(false);
    expect(isExcluded("AirPods Pro 3 MagSafe Charging Case", "Apple AirPods Pro 3 with Charging Case", ["case"])).toBe(false);
    expect(isExcluded("Xiaomi Smart Band 8 aktivitásmérő", "WOWME Vital, Black", ["szíj", "csereszíj"])).toBe(false);
    expect(isExcluded("Anything", "Saved", [])).toBe(false);
  });
  it("product words: a TV isn't headphones; word starts count; no words = no check", () => {
    const headphones = ["fejhallgató", "fülhallgató", "headphones"];
    expect(looksLike("Sony Bravia 43 4K TV", headphones)).toBe(false);
    expect(looksLike("Sennheiser MOMENTUM 4 Bluetooth fejhallgató szürke", headphones)).toBe(true);
    expect(looksLike("Xiaomi aktivitásmérők", ["aktivitásmérő"])).toBe(true);
    expect(looksLike("Anything", [])).toBe(true);
  });
  it("relevance: query words, identifiers and verified stores count; excluded titles don't", () => {
    const spec = SearchSpec.parse({ anchor: { title: "Garmin Venu 3 okosóra (010-02784-01)", brand: "Garmin" }, excludeWords: ["szíj"] });
    const q = "Garmin Venu 3 okosóra -szíj";
    const page = relevance({ url: "https://www.aqua.hu/garmin-venu-3-010-02784-01", title: "Garmin Venu 3 okosóra" }, q, spec);
    const other = relevance({ url: "https://www.shop.hu/garmin-venu-3", title: "Garmin Venu 3 okosóra" }, q, spec);
    const strap = relevance({ url: "https://www.shop.hu/szij", title: "Szíj Garmin Venu 3 okosórához" }, q, spec);
    expect(page).toBeGreaterThan(other);
    expect(other).toBeGreaterThan(strap);
    expect(relevance({ url: "https://blog.hu/x", title: "Kerti bútor" }, q, spec)).toBe(0);
  });
});
