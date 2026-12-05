import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests, schema } from "./db";
import { setFetchDeps } from "./live/fetch";
import { trackFromUrl } from "./test-lab";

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
