import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "../db";
import { createCapture } from "../captures";
import { setFetchDeps } from "../live/fetch";
import { mapImmersiveStores, mapShoppingResults, serpCall, SerpBudgetExceeded, setSerpTransport, stripTracking } from "../live/serpapi";
import { discover, trackedCandidates } from "./live";

/** Recorded SerpApi responses and saved store pages (5 Dec 2026). No test touches the network. */
const dir = path.join(__dirname, "..", "live", "__fixtures__");
const json = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const page = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");
const shopping = json("serp-shopping-venu3.json");
const venu3 = json("serp-immersive-venu3.json");
const venu3s = json("serp-immersive-venu3s.json");

beforeEach(async () => {
  await resetDbForTests();
  process.env.SERPAPI_MONTHLY_BUDGET = "200";
  // These tests cover the WP10 Google Shopping discovery; the WP11 search discovery has its own tests.
  process.env.LIVE_DISCOVERY = "serpapi";
});
afterEach(() => {
  setSerpTransport(null);
  setFetchDeps(null);
  delete process.env.LIVE_DISCOVERY;
});

describe("SerpApi mapping", () => {
  it("maps Google Shopping cards: store, unverified price, immersive token", () => {
    const cards = mapShoppingResults(shopping);
    expect(cards).toHaveLength(12);
    expect(cards[2]).toMatchObject({ position: 3, title: "Garmin Venu 3", store: "Alza.hu", serpPrice: 134990, multipleSources: true });
    expect(cards[2].pageToken).toBeTruthy();
  });

  it("maps Immersive Product stores to direct store links without click trackers", () => {
    const stores = mapImmersiveStores(venu3);
    expect(stores.map((s) => s.store)).toEqual(["Alza.hu", "Konzol Stúdió", "Garmin"]);
    expect(stores[1]).toMatchObject({ url: "https://www.konzolstudio.hu/garmin-venu-3-okosora-fekete-010-02784-01-191003", serpPrice: 131990 });
    expect(stores.every((s) => !/srsltid|utm_/.test(s.url))).toBe(true);
    expect(mapImmersiveStores(venu3s).length).toBeGreaterThan(10);
  });

  it("strips tracking parameters only", () => {
    expect(stripTracking("https://a.hu/p?id=2&srsltid=x&utm_source=g")).toBe("https://a.hu/p?id=2");
  });
});

describe("SerpApi cache and budget", () => {
  it("serves the same query from the 24 h cache without a second call", async () => {
    let calls = 0;
    setSerpTransport(async () => (calls++, shopping));
    await serpCall({ engine: "google_shopping", q: "Garmin Venu 3 okosóra" });
    await serpCall({ engine: "google_shopping", q: "Garmin Venu 3 okosóra" });
    expect(calls).toBe(1);
  });

  it("stops at SERPAPI_MONTHLY_BUDGET", async () => {
    process.env.SERPAPI_MONTHLY_BUDGET = "1";
    setSerpTransport(async () => shopping);
    await serpCall({ engine: "google_shopping", q: "a" });
    await expect(serpCall({ engine: "google_shopping", q: "b" })).rejects.toBeInstanceOf(SerpBudgetExceeded);
  });
});

describe("LiveProvider.discover (recorded responses, fake network)", () => {
  const tokenVenu3 = shopping.shopping_results[2].immersive_product_page_token;
  const tokenVenu3s = shopping.shopping_results[0].immersive_product_page_token;

  function fakeWorld() {
    const queries: string[] = [];
    setSerpTransport(async (p) => {
      if (p.engine === "google_shopping") return queries.push(p.q), shopping;
      if (p.page_token === tokenVenu3) return venu3;
      if (p.page_token === tokenVenu3s) return venu3s;
      return { product_results: { stores: [] } };
    });
    const pages: Record<string, string> = {
      "https://www.konzolstudio.hu/garmin-venu-3-okosora-fekete-010-02784-01-191003": page("page-www.konzolstudio.hu.html"),
      "https://www.emag.hu/garmin-venu-3s-okosora-elefantcsont-kremarany-szilikon-szijjal-010-02785-04/pd/DWG4FYYBM": page("page-www.emag.hu.html"),
      "https://www.notebook.hu/garmin-venu-3s-okosora-francia-szurke-kremarany-szilikon-szijjal-505365-363039": page("page-www.notebook.hu.html"),
    };
    const fetched: string[] = [];
    setFetchDeps({
      gapMs: 0,
      fetch: (async (input: string | URL) => {
        const url = String(input);
        fetched.push(url);
        if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
        if (url.startsWith("https://garmin.hu/")) return new Response(page("page-garmin.hu.html"), { status: 200, headers: { "content-type": "text/html" } });
        const body = Object.entries(pages).find(([k]) => url.split("?")[0] === k.split("?")[0])?.[1];
        return body ? new Response(body, { status: 200, headers: { "content-type": "text/html" } }) : new Response("", { status: 404 });
      }) as typeof fetch,
    });
    return { queries, fetched };
  }

  async function saveFromAlza() {
    return createCapture({
      url: "https://www.alza.hu/garmin-venu-3-fekete-fekete-kerettel-szilikon-szijjal-d7897440.htm",
      title: "Garmin Venu 3 fekete, fekete kerettel, szilikon szíjjal",
      brand: "Garmin",
      gtin: "0753759314743",
      price: 134990,
      currency: "HUF",
      extraction: {},
      idempotencyKey: "alza-venu3-1",
    });
  }

  it("finds the same watch at another store (GTIN) and keeps variants as alternatives", async () => {
    const w = fakeWorld();
    const r = await saveFromAlza();
    const sum = await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(w.queries[0]).toBe("0753759314743"); // GTIN first
    expect(sum.searched).toBe(true);

    const tracked = await trackedCandidates(r.missionId);
    const konzol = tracked.find((o) => o.retailer === "konzolstudio.hu")!;
    expect(konzol).toMatchObject({ matchConfidence: "gtin", source: "live", price: { amount: 131990 }, shipping: null });
    // Venu 3S pages are related but a different model: alternatives, never "exact".
    const alts = tracked.filter((o) => o.matchConfidence === null);
    expect(alts.length).toBeGreaterThan(0);
    expect(alts.length).toBeLessThanOrEqual(3);
    expect(alts.every((o) => /venu 3s/i.test(o.title))).toBe(true);
    expect(sum.newStores).toBe(tracked.length);

    // garmin.hu isn't a supported store: never fetched, listed with the Google Shopping price labelled.
    const db = await getDb();
    const unv = await db.select().from(schema.unverifiedOffers).where(eq(schema.unverifiedOffers.missionId, r.missionId));
    expect(unv.find((u) => u.url.startsWith("https://garmin.hu/"))).toMatchObject({ store: "Garmin", serpPrice: 160900 });
    expect(unv.find((u) => u.url.startsWith("https://garmin.hu/"))!.reason).toMatch(/^not_supported/);
    expect(w.fetched.some((u) => u.includes("garmin.hu"))).toBe(false);
    expect(await db.select().from(schema.offers).where(eq(schema.offers.retailer, "garmin.hu"))).toHaveLength(0);
  });

  it("with LIVE_STORES=all, an unsupported store is fetched; its challenge page makes it unverified (blocked)", async () => {
    process.env.LIVE_STORES = "all";
    try {
      fakeWorld();
      const r = await saveFromAlza();
      await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
      const db = await getDb();
      const unv = await db.select().from(schema.unverifiedOffers).where(eq(schema.unverifiedOffers.missionId, r.missionId));
      expect(unv.find((u) => u.url.startsWith("https://garmin.hu/"))!.reason).toMatch(/^blocked/);
    } finally {
      delete process.env.LIVE_STORES;
    }
  });

  it("never fetches the store the product was saved from, nor comparison sites", async () => {
    const w = fakeWorld();
    const r = await saveFromAlza();
    await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(w.fetched.some((u) => u.includes("alza.hu"))).toBe(false);
    expect(w.fetched.some((u) => /arukereso|argep/.test(u))).toBe(false);
  });

  it("is idempotent: a second run adds no new stores or duplicate observations", async () => {
    fakeWorld();
    const r = await saveFromAlza();
    await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    const db = await getDb();
    const obsBefore = (await db.select().from(schema.priceObservations)).length;
    const again = await discover(r.missionId, { deadlineMs: Date.now() + 60_000, minAgeMs: 0 });
    expect(again.claimed).toBe(true);
    expect(again.newStores).toBe(0);
    expect((await db.select().from(schema.priceObservations)).length).toBe(obsBefore);
  });

  it("demotes a tracked 'same product' that the identity rules no longer accept, and keeps ≤ 3 alternatives", async () => {
    fakeWorld();
    const r = await saveFromAlza();
    await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    const db = await getDb();
    const konzol = (await trackedCandidates(r.missionId)).find((o) => o.retailer === "konzolstudio.hu")!;
    // Pretend an earlier, looser rule tracked a leather-band edition as the same product.
    await db.update(schema.offers).set({ title: "Garmin Venu 3 fekete, bőr szíjjal", gtin: null }).where(eq(schema.offers.id, konzol.id));
    await db.update(schema.trackedOffers).set({ matchConfidence: "model_variant" }).where(eq(schema.trackedOffers.offerId, konzol.id));
    // This time the store isn't listed again (empty search, cache cleared), so only stored fields are re-checked.
    await db.delete(schema.serpCache);
    setSerpTransport(async () => ({ shopping_results: [] }));
    await discover(r.missionId, { deadlineMs: Date.now() + 60_000, minAgeMs: 0 });
    const after = await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.missionId, r.missionId));
    expect(after.find((t) => t.offerId === konzol.id)).toMatchObject({ role: "alternative", matchConfidence: null });
    expect(after.filter((t) => t.role === "alternative" && t.offerId !== konzol.id).length).toBeLessThanOrEqual(3);
  });

  it("without a GTIN, tries the part number, then text queries, until results are relevant", async () => {
    const w = fakeWorld();
    const junk = { shopping_results: [{ position: 1, title: "Okos fitnesz karkötő", source: "eMAG", extracted_price: 9266, immersive_product_page_token: "x" }] };
    setSerpTransport(async (p) => {
      if (p.engine !== "google_shopping") return venu3;
      w.queries.push(p.q);
      return p.q === "Garmin Venu 3 okosóra" ? shopping : junk;
    });
    const r = await createCapture({
      url: "https://www.alza.hu/garmin-venu-3-d7897440.htm",
      title: "Garmin Venu 3 okosóra fekete (010-02784-01)",
      brand: "Garmin",
      model: "010-02784-01",
      price: 134990,
      currency: "HUF",
      extraction: {},
      idempotencyKey: "no-gtin-1",
    });
    const sum = await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(w.queries).toEqual(["010-02784-01", "Garmin Venu 3 okosóra"]);
    expect(sum.exact).toBeGreaterThan(0);
  });

  it("keeps searching when the first results are only single-store cards from unsupported stores", async () => {
    const w = fakeWorld();
    const singles = { shopping_results: [1, 2, 3, 4].map((i) => ({ position: i, title: "Garmin Venu 3 fekete", source: `Bolt ${i}`, extracted_price: 130000 + i, immersive_product_page_token: `t${i}` })) };
    setSerpTransport(async (p) => {
      if (p.engine !== "google_shopping") return p.page_token === shopping.shopping_results[2].immersive_product_page_token ? venu3 : { product_results: { stores: [] } };
      w.queries.push(p.q);
      return w.queries.length === 1 ? singles : shopping;
    });
    const r = await saveFromAlza();
    const sum = await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(w.queries.length).toBeGreaterThanOrEqual(2);
    expect(sum.exact).toBeGreaterThan(0);
  });

  it("searches the supported stores by name first; Google Shopping only when that finds too little", async () => {
    const w = fakeWorld();
    const engines: string[] = [];
    const organic = {
      organic_results: [
        { link: "https://www.konzolstudio.hu/garmin-venu-3-okosora-fekete-010-02784-01-191003", title: "Garmin Venu 3 okosóra - Fekete (010-02784-01) - Konzol Stúdió" },
        { link: "https://www.notebook.hu/kategoria/okosorak", title: "Garmin Venu 3 okosórák - Notebook.hu" },
        { link: "https://www.alza.hu/garmin-venu-3-d7897440.htm", title: "Garmin Venu 3 fekete" },
      ],
    };
    setSerpTransport(async (p) => {
      engines.push(p.engine);
      if (p.engine === "google") return p.q.includes("site:konzolstudio.hu") ? organic : { organic_results: [] };
      if (p.engine === "google_shopping") return w.queries.push(p.q), shopping;
      return p.page_token === shopping.shopping_results[2].immersive_product_page_token ? venu3 : { product_results: { stores: [] } };
    });
    const r = await saveFromAlza();
    const sum = await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(engines.filter((e) => e === "google")).toHaveLength(2); // 21 stores in two site: batches
    expect(engines[0]).toBe("google");
    // Only one same-product store from the site search (the notebook.hu hit is a category page, alza isn't supported),
    // so Google Shopping fills in.
    expect(w.queries.length).toBeGreaterThan(0);
    expect(w.fetched.some((u) => u.includes("alza.hu"))).toBe(false);
    const tracked = await trackedCandidates(r.missionId);
    expect(tracked.find((o) => o.retailer === "konzolstudio.hu")?.matchConfidence).toBe("gtin");
    expect(sum.unverified).toBeGreaterThanOrEqual(0);
    const db = await getDb();
    const unv = await db.select().from(schema.unverifiedOffers).where(eq(schema.unverifiedOffers.missionId, r.missionId));
    expect(unv.some((u) => u.url.includes("/kategoria/"))).toBe(false); // non-product hits are dropped silently
  });

  it("overlapping runs search a mission once", async () => {
    fakeWorld();
    const r = await saveFromAlza();
    const [a, b] = await Promise.all([discover(r.missionId, { deadlineMs: Date.now() + 60_000 }), discover(r.missionId, { deadlineMs: Date.now() + 60_000 })]);
    expect([a.claimed, b.claimed].sort()).toEqual([false, true]);
  });

  it("stops cleanly when the SerpApi budget is used up", async () => {
    fakeWorld();
    process.env.SERPAPI_MONTHLY_BUDGET = "0";
    const r = await saveFromAlza();
    const sum = await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(sum).toMatchObject({ budgetExceeded: true, newStores: 0 });
  });
});
