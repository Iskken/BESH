import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests } from "../db";
import { setFetchDeps } from "../live/fetch";
import { setDataForSeoTransport } from "../live/dataforseo";
import { setSerpTransport } from "../live/serpapi";
import { rank, searchProducts, settleTier } from "./engine";
import { isHungarianShop, searchFind, setQueryStagger } from "./finder";
import { SearchSpec, type SearchResult } from "./spec";
import { searchProductsTool } from "./tool";

const page = (f: string) => fs.readFileSync(path.join(__dirname, "..", "live", "__fixtures__", f), "utf8");
const KONZOL = "https://www.konzolstudio.hu/garmin-venu-3-okosora-fekete-010-02784-01-191003";
const NOTEBOOK = "https://www.notebook.hu/garmin-venu-3s-okosora-francia-szurke-kremarany-szilikon-szijjal-505365-363039";
const EMAG = "https://www.emag.hu/garmin-venu-3s-okosora-elefantcsont-kremarany-szilikon-szijjal-010-02785-04/pd/DWG4FYYBM";
const PCX = "https://www.pcx.hu/garmin-venu-3-feher";

const anchor = { title: "Garmin Venu 3 okosóra fekete", brand: "Garmin", gtin: "0753759314743", price: 134990, url: "https://www.alza.hu/garmin-venu-3-d7897440.htm" };

/** Fake DataForSEO search: every query returns these organic results; returns the queries run. */
function google(results: { url: string; title: string }[]) {
  const ran: string[] = [];
  setDataForSeoTransport(async (_endpoint, tasks) => {
    ran.push(String((tasks[0] as { keyword: string }).keyword).replace(/ -site:\S+/g, ""));
    return { status_code: 20000, tasks: [{ status_code: 20000, result: [{ items: results.map((r) => ({ type: "organic", url: r.url, title: r.title, breadcrumb: null, description: null })) }] }] };
  });
  return ran;
}

beforeEach(async () => {
  await resetDbForTests();
  setQueryStagger(0);
  setFetchDeps({
    gapMs: 0,
    fetch: (async (input: string | URL) => {
      const url = String(input);
      const html = (b: string) => new Response(b, { status: 200, headers: { "content-type": "text/html" } });
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      if (url.startsWith(KONZOL)) return html(page("page-www.konzolstudio.hu.html"));
      if (url.startsWith(NOTEBOOK)) return html(page("page-www.notebook.hu.html"));
      if (url.startsWith(EMAG)) return html(page("page-www.emag.hu.html"));
      if (url.startsWith("https://www.pcx.hu/") || url.startsWith("https://www.polar-shop.hu/")) return new Response("", { status: 403 });
      return new Response("", { status: 404 });
    }) as typeof fetch,
  });
});
afterEach(() => {
  setDataForSeoTransport(null);
  setFetchDeps(null);
});

describe("searchFind (queries in, ranked pages out, no model)", () => {
  const spec = (over: object = {}) => SearchSpec.parse({ anchor, ...over });
  it("runs the agent's queries as written; drops comparison and social sites and its exclude words; ranks by relevance", async () => {
    const asked: string[] = [];
    const r = await searchFind(spec({ queries: ["Garmin Venu 3 ár", "Polar Ignite 3 ár"], excludeWords: ["szíj"] }), async (q) => {
      asked.push(q);
      return q.startsWith("Garmin")
        ? [{ url: "https://www.emag.hu/szij-garmin-venu-3", title: "Szíj Garmin Venu 3 okosórához" }, { url: "https://www.arukereso.hu/x", title: "Venu 3 árak" }, { url: KONZOL, title: "Garmin Venu 3" }]
        : [{ url: "https://www.youtube.com/watch?v=1", title: "Polar Ignite 3" }, { url: "https://www.polar-shop.hu/ignite-3", title: "Polar Ignite 3" }, { url: "https://blog.hu/x", title: "Kerti bútor" }];
    });
    expect(asked).toEqual(["Garmin Venu 3 ár", "Polar Ignite 3 ár"]);
    // The strap has the agent's exclude word and the unrelated blog page no query word: both skipped.
    expect(r.candidates.map((c) => c.url)).toEqual([KONZOL, "https://www.polar-shop.hu/ignite-3"]);
    expect(r.candidates[0]).toMatchObject({ origin: "search", tier: "exact", reason: "" });
  });
  it("reads only Hungarian shops that let our bot in: foreign sites and eMAG/Alza/Allegro are skipped before any page is read", async () => {
    const r = await searchFind(spec({ queries: ["Garmin Venu 3 okosóra"] }), async () => [
      { url: "https://www.trendyol.com/ro/garmin/venu-3-p-1", title: "Garmin Venu 3 okosóra" },
      { url: "https://www.idealo.at/preisvergleich/venu-3.html", title: "Garmin Venu 3 okosóra" },
      { url: "https://www.emag.hu/garmin-venu-3/pd/X/", title: "Garmin Venu 3 okosóra" },
      { url: "https://www.alza.hu/garmin-venu-3-d1.htm", title: "Garmin Venu 3 okosóra" },
      { url: KONZOL, title: "Garmin Venu 3 okosóra" },
      { url: "https://www.mi.com/hu/product/venu-3/", title: "Garmin Venu 3 okosóra" },
    ]);
    expect(r.candidates.map((c) => c.url)).toEqual([KONZOL, "https://www.mi.com/hu/product/venu-3/"]);
    expect(isHungarianShop("https://shop.example.com/hu-hu/p/1")).toBe(true);
    expect(isHungarianShop("https://www.pazaruvaj.com/p/1")).toBe(false);
  });
  it("without queries (no agent plan), searches the product by identifiers, by name and on the verified stores", async () => {
    const r = await searchFind(spec(), async () => []);
    expect(r.queries[0]).toMatch(/^"753759314743"|^"0753759314743"/);
    expect(r.queries[1]).toBe("Garmin Venu 3");
    expect(r.queries[2]).toMatch(/^Garmin Venu 3 \(site:emag\.hu OR /);
  });
  it("one failed query doesn't sink the search; all failing does", async () => {
    const r = await searchFind(spec({ queries: ["Venu 3 ár", "Venu 3 vásárlás"] }), async (q) => {
      if (q.includes("vásárlás")) throw new Error("DataForSEO 40101: Internal SE Server Error.");
      return [{ url: KONZOL, title: "Garmin Venu 3" }];
    });
    expect(r.candidates).toHaveLength(1);
    await expect(
      searchFind(spec({ queries: ["x fails"] }), async () => {
        throw new Error("DataForSEO 40101: down");
      }),
    ).rejects.toThrow("40101");
  });
});

describe("settleTier (code corrects the search model's closeness)", () => {
  const a = { title: "Garmin Venu 3 okosóra fekete", brand: "Garmin", model: null, gtin: "0753759314743" };
  it("a barcode match is exact whatever was claimed", () => {
    expect(settleTier(a, { title: "Garmin Venu 3", brand: "Garmin", model: null, gtin: "753759314743" }, "category").tier).toBe("exact");
  });
  it("a different brand is category, even if claimed exact", () => {
    expect(settleTier(a, { title: "Polar Ignite 3", brand: "Polar", model: null, gtin: null }, "exact")).toMatchObject({ tier: "category" });
  });
  it("same model in another colour is a variant", () => {
    expect(settleTier(a, { title: "Garmin Venu 3 okosóra fehér", brand: "Garmin", model: null, gtin: null }, "exact")).toMatchObject({ tier: "variant", reasons: ["Different colour"] });
  });
  it("phones: storage and colour are variants, Pro Max is a related model, iPhone means Apple", () => {
    const iphone = { title: "iphone 18 pro 256gb burgundy", brand: null, model: null, gtin: null };
    const page = (title: string) => ({ title, brand: "Apple", model: null, gtin: null });
    expect(settleTier(iphone, page("Apple iPhone 18 Pro 256GB ROM (Burgundi)"), "exact").tier).toBe("exact");
    expect(settleTier(iphone, page("Apple iPhone 18 Pro 256GB - Ezüst"), "exact")).toMatchObject({ tier: "variant", reasons: ["Different colour"] });
    expect(settleTier(iphone, page("Apple iPhone 18 Pro 512GB Burgundi"), "exact")).toMatchObject({ tier: "variant", reasons: ["Different storage (512GB)"] });
    expect(settleTier(iphone, page("Apple iPhone 18 Pro Max 256GB ROM (Burgundi)"), "exact").tier).toBe("generation");
    expect(settleTier(iphone, page("Apple iPhone 17 Pro 256GB"), "exact").tier).toBe("brand");
  });
  it("Venu 3S for a Venu 3 is a related model (generation tier at the closest)", () => {
    expect(settleTier(a, { title: "Garmin Venu 3S okosóra", brand: "Garmin", model: null, gtin: null }, "exact").tier).toBe("generation");
  });
});

describe("searchProducts", () => {
  it("exact scope: code decides closeness from the page; a related model becomes a close match", async () => {
    const ran = google([
      { url: KONZOL, title: "Garmin Venu 3 okosóra - Fekete" },
      { url: NOTEBOOK, title: "GARMIN Venu 3S okosóra" },
    ]);
    const r = await searchProducts({ anchor, scope: "exact", queries: ["Garmin Venu 3 fekete ár"] });
    expect(ran).toEqual(["Garmin Venu 3 fekete ár"]);
    expect(r.results[0]).toMatchObject({ store: "konzolstudio.hu", tier: "exact", price: 131990, verified: true, inScope: true });
    expect(r.results[0].reasons).toContain("Same barcode (GTIN)");
    expect(r.results[1]).toMatchObject({ store: "notebook.hu", tier: "generation", inScope: false });
    expect(r.results[1].reasons[0]).toMatch(/^Outside your settings/);
    expect(r.stats.searchQueries).toEqual(ran);
  });

  it("pages that can't be read as a product page are left out; prices only come from the pages", async () => {
    google([
      { url: KONZOL, title: "Garmin Venu 3" },
      { url: NOTEBOOK, title: "GARMIN Venu 3S" },
      { url: PCX, title: "Garmin Venu 3 fehér" },
    ]);
    const r = await searchProducts({ anchor, scope: "generation", variant: { color: "any" }, rankBy: "cheapest" });
    expect(r.results.map((x) => [x.store, x.tier, x.price, x.verified])).toEqual([
      ["notebook.hu", "generation", 129900, true],
      ["konzolstudio.hu", "exact", 131990, true],
    ]);
    expect(r.stats.dropped).toMatchObject({ not_a_product_page: 1 });
  });

  it("requirements are 'yes' only when the product title states them; brand excludes apply", async () => {
    google([{ url: KONZOL, title: "Garmin Venu 3" }, { url: NOTEBOOK, title: "GARMIN Venu 3S" }]);
    const r = await searchProducts({ anchor, scope: "category", variant: { color: "any" }, must: ["okosóra", "GPS"] });
    expect(r.results[0].must).toEqual({ okosóra: "yes", GPS: "unknown" });
    const none = await searchProducts({ anchor, scope: "category", brands: { exclude: ["Garmin"] } });
    expect(none.results).toEqual([]);
    expect(none.stats.dropped).toMatchObject({ brand: 2 });
  });

  it("'not this model' leaves out the saved model in any variant and keeps related models", async () => {
    google([{ url: KONZOL, title: "Garmin Venu 3 okosóra - Fekete" }, { url: NOTEBOOK, title: "GARMIN Venu 3S okosóra" }]);
    const r = await searchProducts({ anchor, scope: "category", excludeSameModel: true, variant: { color: "any" }, queries: ["Garmin Venu 3S ár"] });
    expect(r.results.map((x) => [x.store, x.tier])).toEqual([["notebook.hu", "generation"]]);
    expect(r.stats.dropped).toMatchObject({ same_model: 1 });
  });

  it("other models must show one of the agent's product words: watches aren't alternatives to headphones", async () => {
    google([{ url: KONZOL, title: "Sony WH-1000XM5 fejhallgató" }]);
    const r = await searchProducts({ anchor: { title: "Sony WH-1000XM5 fejhallgató", brand: "Sony" }, scope: "category", queries: ["Sony WH-1000XM5 fejhallgató ár"], productWords: ["fejhallgató", "headphones"] });
    expect(r.results).toEqual([]);
    expect(r.stats.dropped).toMatchObject({ other_product_type: 1 });
  });

  it("price limits use only prices read from the store pages", async () => {
    google([{ url: KONZOL, title: "Garmin Venu 3" }, { url: NOTEBOOK, title: "GARMIN Venu 3S" }]);
    const r = await searchProducts({ anchor, scope: "generation", variant: { color: "any" }, price: { max: 130000 } });
    expect(r.results.map((x) => x.price)).toEqual([129900]);
  });

  it("a query DataForSEO can't answer falls back to SerpApi", async () => {
    setDataForSeoTransport(async () => ({ status_code: 20000, tasks: [{ status_code: 40101, status_message: "Internal SE Server Error." }] }));
    const asked: string[] = [];
    setSerpTransport(async (p) => (asked.push(p.q), { organic_results: [{ link: KONZOL, title: "Garmin Venu 3 okosóra - Fekete" }] }));
    process.env.SERPAPI_API_KEY = "test";
    try {
      const r = await searchProducts({ anchor, scope: "exact", queries: ["Garmin Venu 3 fekete ár"] });
      expect(asked).toHaveLength(1);
      expect(r.results[0]).toMatchObject({ store: "konzolstudio.hu", tier: "exact", price: 131990 });
    } finally {
      delete process.env.SERPAPI_API_KEY;
      setSerpTransport(null);
    }
  });

  it("the agent tool runs the same engine with its own queries and labels results by id", async () => {
    const ran = google([{ url: KONZOL, title: "Garmin Venu 3" }]);
    const out = await searchProductsTool.run({ anchor, queries: ["Venu 3 ár -szíj"] });
    expect(ran).toEqual(["Venu 3 ár -szíj"]); // the caller's own minus words are kept as they are
    expect(out.results[0]).toMatchObject({ id: "r1", tier: "exact", verified: true });
    expect(out.searched).toEqual(["Venu 3 ár -szíj"]);
    expect(searchProductsTool.input_schema).toMatchObject({ type: "object" });
  });
});

describe("rank", () => {
  const r = (over: Partial<SearchResult>): SearchResult => ({ url: "u", store: "s", title: "t", brand: null, tier: "exact", price: 100, shipping: null, inStock: true, imageUrl: null, verified: true, inScope: true, must: {}, prefer: {}, reasons: [], unknowns: [], ...over });
  it("best_value weighs nice-to-haves against price; unconfirmed prices last", () => {
    const list = [r({ store: "a", price: 100 }), r({ store: "b", price: 110, prefer: { multipoint: "yes", light: "yes" } }), r({ store: "c", price: null, verified: false })];
    rank(list, SearchSpec.parse({ anchor, rankBy: "best_value", prefer: ["multipoint", "light"] }));
    expect(list.map((x) => x.store)).toEqual(["b", "a", "c"]);
  });
  it("closest_match: tier first, then price", () => {
    const list = [r({ store: "a", tier: "generation", price: 50 }), r({ store: "b", tier: "exact", price: 120 }), r({ store: "c", tier: "exact", price: 100 })];
    rank(list, SearchSpec.parse({ anchor }));
    expect(list.map((x) => x.store)).toEqual(["c", "b", "a"]);
  });
});
