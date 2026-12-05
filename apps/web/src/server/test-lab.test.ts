import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests, schema } from "./db";
import { setFetchDeps } from "./live/fetch";
import { startTracking, trackFromUrl } from "./test-lab";
import { trackOffer, upsertPageOffer } from "./live/store";

const page = (f: string) => fs.readFileSync(path.join(__dirname, "live", "__fixtures__", f), "utf8");
const html = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html" } });

beforeEach(async () => {
  await resetDbForTests();
  setFetchDeps({
    gapMs: 0,
    fetch: (async (input: string | URL) => {
      const url = String(input);
      if (url === "https://www.facebook.com/robots.txt") return html("User-agent: *\nDisallow: /");
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      if (url.startsWith("https://www.notebook.hu/")) return html(page("page-www.notebook.hu.html"));
      if (url.startsWith("https://www.emag.hu/no-price")) return html("<html><head><title>Garmin Venu 3 okosóra - eMAG.hu</title></head><body><h1>Garmin Venu 3 okosóra</h1></body></html>");
      return new Response("", { status: 404 });
    }) as typeof fetch,
  });
});
afterEach(() => setFetchDeps(null));

describe("trackFromUrl (test page)", () => {
  it("a supported store page with a structured price is saved with that price and tracked", async () => {
    const r = await trackFromUrl("https://www.notebook.hu/garmin-venu-3s-505365-363039", null);
    expect(r).toMatchObject({ mode: "store_page", nameSource: "page", note: null });
    const db = await getDb();
    expect((await db.select().from(schema.captures))[0].price).toBe(129900);
    expect(await db.select().from(schema.trackedOffers)).toHaveLength(1);
  });

  it("a supported store page without a price: searched by its own name, not tracked, price unknown", async () => {
    const r = await trackFromUrl("https://www.emag.hu/no-price/pd/X", null);
    expect(r).toMatchObject({ mode: "name_search", name: "Garmin Venu 3 okosóra", nameSource: "page" });
    const db = await getDb();
    expect((await db.select().from(schema.captures))[0]).toMatchObject({ title: "Garmin Venu 3 okosóra", price: null });
    expect(await db.select().from(schema.trackedOffers)).toHaveLength(0);
  });

  it("Facebook Marketplace: robots.txt keeps us out and the URL has no name, so we ask for it", async () => {
    await expect(trackFromUrl("https://www.facebook.com/marketplace/item/1234567890123456/", null)).rejects.toMatchObject({ status: 422, code: "name_needed" });
  });

  it("with a typed name (and price), any link starts a search; the price is the one you entered", async () => {
    const r = await trackFromUrl("https://www.facebook.com/marketplace/item/1234567890123456/", null, { name: "Garmin Venu 3", price: 95000 });
    expect(r).toMatchObject({ mode: "name_search", name: "Garmin Venu 3", nameSource: "you" });
    const db = await getDb();
    expect((await db.select().from(schema.captures))[0]).toMatchObject({ title: "Garmin Venu 3", price: 95000, currency: "HUF" });
    expect(await db.select().from(schema.trackedOffers)).toHaveLength(0);
  });

  it("an unsupported store's URL gives the name when its page can't be read", async () => {
    const r = await trackFromUrl("https://www.alza.hu/garmin-venu-3-fekete-fekete-kerettel-szilikon-szijjal-d7897440.htm", null);
    expect(r).toMatchObject({ mode: "name_search", nameSource: "url", name: "garmin venu 3 fekete fekete kerettel szilikon szijjal" });
  });
});

describe("Start tracking (test page settings)", () => {
  it("a test-page product isn't followed by the daily job until tracking is started", async () => {
    const { recheckDue } = await import("./live/jobs");
    const r = await trackFromUrl("https://www.notebook.hu/garmin-venu-3s-505365-363039", null);
    const db = await getDb();
    await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" });
    expect(await recheckDue(50, Date.now() + 60_000)).toMatchObject({ checked: 0 });
    await startTracking(r.missionId, { alertDropPercent: 10, alternatives: true, stores: null });
    expect(await recheckDue(50, Date.now() + 60_000)).toMatchObject({ checked: 1 });
  });

  it("saves the settings and drops stores and alternatives the settings exclude", async () => {
    const r = await trackFromUrl("https://www.notebook.hu/garmin-venu-3s-505365-363039", null);
    const db = await getDb();
    const add = async (url: string, role: "exact" | "alternative") => {
      const id = await upsertPageOffer({ title: "Garmin Venu 3S", brand: "Garmin", model: null, gtin: null, sku: null, size: null, color: null, imageUrl: null, canonicalUrl: url }, "live");
      await trackOffer(r.missionId, id, role, role === "exact" ? "model_variant" : null);
    };
    await add("https://www.pcx.hu/venu-3s", "exact");
    await add("https://www.emag.hu/venu-3s/pd/X", "exact");
    await add("https://ipon.hu/shop/termek/venu-3s-gray/1", "alternative");
    const res = await startTracking(r.missionId, { alertDropPercent: 15, alternatives: false, stores: ["pcx.hu", "notebook.hu", "ipon.hu"] });
    expect(res.tracked).toBe(2); // original (notebook) + pcx; eMAG not chosen, iPon is an alternative
    const [m] = await db.select().from(schema.missions);
    expect(m).toMatchObject({ tracking: true, trackConfig: { alertDropPercent: 15, alternatives: false, stores: ["pcx.hu", "notebook.hu", "ipon.hu"] } });
  });
});
