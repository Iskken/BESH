import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "../db";
import { createCapture } from "../captures";
import { missionAction } from "../missions";
import { resetApiFallbackStateForTests, setApiFallbackDfsTransport } from "./api-fallback";
import { setFetchDeps } from "./fetch";
import { setSerpTransport } from "./serpapi";
import { trackOffer, upsertPageOffer } from "./store";
import { BROKEN_AFTER_FAILURES, recheckDue, rediscover, runDaily } from "./jobs";

/** A store page whose price/shipping/stock the test controls. */
const pages = new Map<string, { price: number; shipping: number | null; inStock: boolean } | "404" | "403">();
const ORIGINAL = "https://shop-a.example.hu/garmin-venu-3";
const OTHER = "https://shop-b.example.hu/venu-3-fekete";
const html = (p: { price: number; shipping: number | null; inStock: boolean }) =>
  `<html><head><title>Garmin Venu 3</title><script type="application/ld+json">${JSON.stringify({
    "@type": "Product",
    name: "Garmin Venu 3 okosóra fekete",
    brand: { name: "Garmin" },
    gtin13: "0753759314743",
    offers: {
      "@type": "Offer",
      price: p.price,
      priceCurrency: "HUF",
      availability: p.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      ...(p.shipping == null ? {} : { shippingDetails: { shippingRate: { value: p.shipping, currency: "HUF" } } }),
    },
  })}</script></head><body><h1>Garmin Venu 3</h1></body></html>`;

const savedEnv = {
  SERPAPI_API_KEY: process.env.SERPAPI_API_KEY,
  DATAFORSEO_LOGIN: process.env.DATAFORSEO_LOGIN,
  DATAFORSEO_PASSWORD: process.env.DATAFORSEO_PASSWORD,
  LIVE_DAILY_REDISCOVER: process.env.LIVE_DAILY_REDISCOVER,
};

let fetches = 0;
beforeEach(async () => {
  await resetDbForTests();
  resetApiFallbackStateForTests();
  setApiFallbackDfsTransport(null);
  pages.clear();
  fetches = 0;
  delete process.env.SERPAPI_API_KEY;
  delete process.env.DATAFORSEO_LOGIN;
  delete process.env.DATAFORSEO_PASSWORD;
  delete process.env.LIVE_DAILY_REDISCOVER;
  setFetchDeps({
    gapMs: 0,
    fetch: (async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      fetches++;
      const p = pages.get(url);
      if (!p || p === "404") return new Response("", { status: 404 });
      if (p === "403") return new Response("", { status: 403 });
      return new Response(html(p), { status: 200, headers: { "content-type": "text/html" } });
    }) as typeof fetch,
  });
  setSerpTransport(async () => ({ shopping_results: [] }));
  // These tests cover the WP10 jobs with Google Shopping discovery; the WP11 search has its own tests.
  process.env.LIVE_DISCOVERY = "serpapi";
});
afterEach(() => {
  setFetchDeps(null);
  setSerpTransport(null);
  setApiFallbackDfsTransport(null);
  resetApiFallbackStateForTests();
  delete process.env.OFFER_PROVIDER;
  delete process.env.LIVE_DISCOVERY;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

/** A saved watch (original page, 150 000 Ft) plus one other store tracked as the same product (GTIN). */
async function setup(otherPrice = 149_000) {
  pages.set(ORIGINAL, { price: 150_000, shipping: 1990, inStock: true });
  pages.set(OTHER, { price: otherPrice, shipping: 1490, inStock: true });
  const r = await createCapture({ url: ORIGINAL, title: "Garmin Venu 3 okosóra fekete", brand: "Garmin", gtin: "0753759314743", price: 150_000, currency: "HUF", extraction: {}, idempotencyKey: `jobs-${Math.random()}` });
  const offerId = await upsertPageOffer({ title: "Garmin Venu 3 okosóra fekete", brand: "Garmin", model: null, gtin: "0753759314743", sku: null, size: null, color: null, imageUrl: null, canonicalUrl: OTHER }, "live");
  await trackOffer(r.missionId, offerId, "exact", "gtin");
  const db = await getDb();
  // Already searched (no discovery in these tests), and everything is due now.
  await db.update(schema.missions).set({ liveSearchedAt: new Date().toISOString() }).where(eq(schema.missions.id, r.missionId));
  await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" });
  return { missionId: r.missionId, offerId };
}

const soon = () => Date.now() + 60_000;
async function observations(offerId: string) {
  const db = await getDb();
  return db.select().from(schema.priceObservations).where(eq(schema.priceObservations.offerId, offerId));
}
async function tracked(offerId: string) {
  const db = await getDb();
  return (await db.select().from(schema.trackedOffers).where(eq(schema.trackedOffers.offerId, offerId)))[0];
}

describe("recheckDue", () => {
  it("writes an observation only when something changed", async () => {
    const { offerId } = await setup();
    const first = await recheckDue(50, soon());
    expect(first).toMatchObject({ checked: 2, failed: 0 });
    expect(await observations(offerId)).toHaveLength(1); // first reading of the other store

    const db = await getDb();
    await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" });
    const same = await recheckDue(50, soon());
    expect(same).toMatchObject({ checked: 2, changed: 0 });
    expect(await observations(offerId)).toHaveLength(1);

    pages.set(OTHER, { price: 139_000, shipping: 1490, inStock: true });
    await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" });
    const changed = await recheckDue(50, soon());
    expect(changed.changed).toBe(1);
    const obs = await observations(offerId);
    expect(obs.map((o) => o.price)).toEqual([149_000, 139_000]);
    expect(obs[1]).toMatchObject({ source: "live", shipping: 1490, inStock: true });
  });

  it("schedules the next check about LIVE_RECHECK_HOURS later and leaves rows not yet due alone", async () => {
    const { offerId } = await setup();
    await recheckDue(50, soon());
    const t = await tracked(offerId);
    const hours = (Date.parse(t.nextCheckAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(11.4);
    expect(hours).toBeLessThan(12.6);
    expect(await recheckDue(50, soon())).toMatchObject({ checked: 0 });
  });

  it("a failure never writes a price; stale after 1 failure, broken after 5, ok again on success", async () => {
    const { missionId, offerId } = await setup();
    await recheckDue(50, soon());
    const before = (await observations(offerId)).length;
    pages.set(OTHER, "404");
    for (let i = 1; i <= BROKEN_AFTER_FAILURES; i++) {
      await recheckDue(50, soon(), missionId);
      const t = await tracked(offerId);
      expect(t.failCount).toBe(i);
      expect(t.status).toBe(i >= BROKEN_AFTER_FAILURES ? "broken" : "stale");
      expect(t.lastError).toMatch(/^not_found/);
    }
    expect(await observations(offerId)).toHaveLength(before);
    pages.set(OTHER, { price: 149_000, shipping: 1490, inStock: true });
    await recheckDue(50, soon(), missionId);
    expect(await tracked(offerId)).toMatchObject({ status: "ok", failCount: 0, lastError: null });
  });

  it("never checks paused or done missions", async () => {
    const { missionId } = await setup();
    await missionAction(missionId, { action: "pause" });
    expect(await recheckDue(50, soon())).toMatchObject({ checked: 0 });
    expect(await recheckDue(50, soon(), missionId)).toMatchObject({ checked: 0 });
    expect(fetches).toBe(0);
  });

  it("stops before the deadline and releases what it didn't check", async () => {
    const { offerId } = await setup();
    const r = await recheckDue(50, Date.now() + 5_000);
    expect(r).toMatchObject({ checked: 0, skippedForDeadline: 2 });
    expect(await tracked(offerId)).toMatchObject({ claimedUntil: null, nextCheckAt: "2000-01-01T00:00:00.000Z" });
  });

  it("overlapping runs (cron + Recheck now) check each row once", async () => {
    await setup();
    const [a, b] = await Promise.all([recheckDue(50, soon()), recheckDue(50, soon())]);
    expect(a.checked + b.checked).toBe(2);
    expect(fetches).toBe(2);
  });

  it("uses the product's own alert threshold", async () => {
    process.env.OFFER_PROVIDER = "live";
    const { missionId } = await setup(149_000);
    const db = await getDb();
    await db.update(schema.missions).set({ trackConfig: { alertDropPercent: 20 } });
    await recheckDue(50, soon(), missionId);
    pages.set(OTHER, { price: 129_000, shipping: 1490, inStock: true }); // ~13 %: below a 20 % threshold
    await recheckDue(50, soon(), missionId);
    const drops = (await db.select().from(schema.notifications)).filter((n) => n.dedupeKey.includes(":price_drop:"));
    expect(drops).toHaveLength(0);
  });

  it("price drop ≥ 10 % re-runs the mission and notifies once (dedupe holds)", async () => {
    process.env.OFFER_PROVIDER = "live";
    const { missionId } = await setup(149_000);
    await recheckDue(50, soon(), missionId); // baseline: 149 000 + 1 490 delivered
    const db = await getDb();
    const drops = async () =>
      (await db.select().from(schema.notifications).where(and(eq(schema.notifications.missionId, missionId), eq(schema.notifications.channel, "in_app")))).filter((n) =>
        n.dedupeKey.includes(":price_drop:"),
      );
    pages.set(OTHER, { price: 129_000, shipping: 1490, inStock: true }); // ~13 % cheaper
    await recheckDue(50, soon(), missionId);
    expect(await drops()).toHaveLength(1);
    expect((await drops())[0].body).toContain("130 490 Ft");
    await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" });
    await recheckDue(50, soon(), missionId);
    expect(await drops()).toHaveLength(1);
    const recs = await db.select().from(schema.recommendations).where(eq(schema.recommendations.missionId, missionId));
    expect(recs.length).toBeGreaterThan(0);
  });

  it("API fallback recovers exact price, shipping and stock on 403 without site: operator", async () => {
    process.env.SERPAPI_API_KEY = "test-serp-key";
    const alzaUrl = "https://www.alza.hu/garmin-venu-3-d13242132.htm";
    pages.set(ORIGINAL, { price: 150_000, shipping: 1990, inStock: true });
    pages.set(alzaUrl, "403");
    const r = await createCapture({
      url: ORIGINAL,
      title: "Garmin Venu 3 okosóra fekete",
      brand: "Garmin",
      gtin: "0753759314743",
      price: 150_000,
      currency: "HUF",
      extraction: {},
      idempotencyKey: `fallback-1-${Math.random()}`,
    });
    const offerId = await upsertPageOffer(
      {
        title: "Garmin Venu 3 okosóra fekete",
        brand: "Garmin",
        model: null,
        gtin: "0753759314743",
        sku: null,
        size: null,
        color: null,
        imageUrl: null,
        canonicalUrl: alzaUrl,
      },
      "live",
    );
    await trackOffer(r.missionId, offerId, "exact", "gtin");
    const db = await getDb();
    await db.update(schema.trackedOffers).set({ status: "stale", failCount: 2, lastError: "blocked: HTTP 403", nextCheckAt: "2000-01-01T00:00:00.000Z" }).where(eq(schema.trackedOffers.offerId, offerId));

    const queries: string[] = [];
    setSerpTransport(async (params) => {
      queries.push(params.q);
      return {
        organic_results: [
          {
            link: "https://www.alza.hu/garmin-venu-3-d13242132.htm",
            title: "Garmin Venu 3 - Okosóra | Alza.hu",
            rich_snippet: {
              top: {
                extensions: ["619 990 Ft", "Raktáron", "Szállítási díj: 600 Ft"],
                detected_extensions: { price: 619, currency: "Ft" },
              },
            },
          },
        ],
      };
    });

    const summary = await recheckDue(50, soon(), r.missionId);
    expect(summary).toMatchObject({ checked: 2, failed: 0, changed: 2 });
    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toContain("site:");
    expect(queries[0]).toContain("alza.hu");
    expect(queries[0].toLowerCase()).toContain("d13242132");

    const obs = await observations(offerId);
    expect(obs).toHaveLength(1);
    expect(obs[0]).toMatchObject({ price: 619_990, shipping: 600, inStock: true });
    expect(await tracked(offerId)).toMatchObject({ status: "ok", failCount: 0, lastError: null });
  });

  it("API fallback ignores truncated detected_extensions.price and keeps inStock: null when missing", async () => {
    process.env.SERPAPI_API_KEY = "test-serp-key";
    const mmUrl = "https://www.mediamarkt.hu/hu/product/_garmin-venu-3-1397928.html";
    pages.set(ORIGINAL, { price: 150_000, shipping: 1990, inStock: true });
    pages.set(mmUrl, "403");
    const r = await createCapture({
      url: ORIGINAL,
      title: "Garmin Venu 3 okosóra fekete",
      brand: "Garmin",
      gtin: "0753759314743",
      price: 150_000,
      currency: "HUF",
      extraction: {},
      idempotencyKey: `fallback-2-${Math.random()}`,
    });
    const offerId = await upsertPageOffer(
      {
        title: "Garmin Venu 3 okosóra fekete",
        brand: "Garmin",
        model: null,
        gtin: "0753759314743",
        sku: null,
        size: null,
        color: null,
        imageUrl: null,
        canonicalUrl: mmUrl,
      },
      "live",
    );
    await trackOffer(r.missionId, offerId, "exact", "gtin");
    const db = await getDb();
    await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" }).where(eq(schema.trackedOffers.offerId, offerId));

    setSerpTransport(async () => ({
      organic_results: [
        {
          link: "https://www.mediamarkt.hu/hu/product/_garmin-venu-3-1397928.html",
          title: "GARMIN Venu 3 okosóra | MediaMarkt",
          rich_snippet: {
            top: {
              extensions: ["120 290 Ft", "Ingyenes szállítás"],
              detected_extensions: { price: 120, currency: "Ft" },
            },
          },
        },
      ],
    }));

    const summary = await recheckDue(50, soon(), r.missionId);
    expect(summary).toMatchObject({ checked: 2, failed: 0 });
    const obs = await observations(offerId);
    expect(obs).toHaveLength(1);
    expect(obs[0]).toMatchObject({ price: 120_290, shipping: 0, inStock: null });
  });

  it("never triggers API fallback on 404 (not_found)", async () => {
    process.env.SERPAPI_API_KEY = "test-serp-key";
    const { missionId, offerId } = await setup();
    pages.set(OTHER, "404");
    let serpCalls = 0;
    setSerpTransport(async () => {
      serpCalls++;
      return {
        organic_results: [
          {
            link: OTHER,
            title: "Garmin Venu 3",
            rich_snippet: { top: { extensions: ["120 000 Ft", "Raktáron"] } },
          },
        ],
      };
    });
    const summary = await recheckDue(50, soon(), missionId);
    expect(summary).toMatchObject({ checked: 2, failed: 1 });
    expect(serpCalls).toBe(0);
    expect(await observations(offerId)).toHaveLength(0);
    expect((await tracked(offerId)).lastError).toMatch(/^not_found/);
  });

  it("skips DataForSEO on subsequent calls after 40104 unverified and falls back to SerpApi", async () => {
    process.env.DATAFORSEO_LOGIN = "login";
    process.env.DATAFORSEO_PASSWORD = "pw";
    process.env.SERPAPI_API_KEY = "test-serp-key";
    const { missionId, offerId } = await setup();
    pages.set(OTHER, "403");

    let dfsCalls = 0;
    setApiFallbackDfsTransport(async () => {
      dfsCalls++;
      return { status_code: 40104, status_message: "Account unverified" };
    });
    setSerpTransport(async () => ({
      organic_results: [
        {
          link: OTHER,
          title: "Garmin Venu 3",
          rich_snippet: { top: { extensions: ["135 000 Ft"] } },
        },
      ],
    }));

    await recheckDue(50, soon(), missionId);
    expect(dfsCalls).toBe(1);
    expect((await observations(offerId))[0]).toMatchObject({ price: 135_000, inStock: null });

    const db = await getDb();
    await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" });
    await recheckDue(50, soon(), missionId);
    expect(dfsCalls).toBe(1); // skipped DataForSEO immediately after 40104
  });
});

describe("rediscover and runDaily", () => {
  it("rediscover skips missions searched in the last 20 h, unless scoped to one mission", async () => {
    const { missionId } = await setup();
    expect(await rediscover(10, soon())).toMatchObject({ searched: 0 });
    expect(await rediscover(10, soon(), missionId)).toMatchObject({ searched: 0 }); // searched < 2 min ago
    const db = await getDb();
    await db.update(schema.missions).set({ liveSearchedAt: "2000-01-01T00:00:00.000Z" });
    expect(await rediscover(10, soon())).toMatchObject({ searched: 1, newStores: 0 });
  });

  it("runDaily takes rows due before the next daily run (a page checked mid-day isn't skipped for 2 days)", async () => {
    await setup();
    const db = await getDb();
    const in10h = new Date(Date.now() + 10 * 3_600_000).toISOString();
    await db.update(schema.trackedOffers).set({ nextCheckAt: in10h });
    expect(await recheckDue(50, soon())).toMatchObject({ checked: 0 }); // not due yet for a strict run
    expect(await runDaily(Date.now() + 120_000)).toMatchObject({ checked: 2 });
  });

  it("runDaily runs price tracking only by default (leaves liveSearchedAt untouched)", async () => {
    await setup();
    const db = await getDb();
    await db.update(schema.missions).set({ liveSearchedAt: "2000-01-01T00:00:00.000Z" });
    pages.set(OTHER, "404");
    const summary = await runDaily(Date.now() + 120_000);
    expect(summary).toEqual({ checked: 2, changed: 1, failed: 1, newStores: 0, skippedForDeadline: 0 });
    const [m] = await db.select().from(schema.missions);
    expect(m.liveSearchedAt).toBe("2000-01-01T00:00:00.000Z");
  });

  it("runDaily with LIVE_DAILY_REDISCOVER=on: rechecks first; rediscover only runs with time left; summary counts", async () => {
    process.env.LIVE_DAILY_REDISCOVER = "on";
    await setup();
    const db = await getDb();
    await db.update(schema.missions).set({ liveSearchedAt: "2000-01-01T00:00:00.000Z" });
    pages.set(OTHER, "404");
    // 20 s: enough for rechecks (12 s reserve), not for discovery (30 s reserve).
    const tight = await runDaily(Date.now() + 20_000);
    expect(tight).toEqual({ checked: 2, changed: 1, failed: 1, newStores: 0, skippedForDeadline: 1 });
    const [m] = await db.select().from(schema.missions);
    expect(m.liveSearchedAt).toBe("2000-01-01T00:00:00.000Z");

    await db.update(schema.trackedOffers).set({ nextCheckAt: "2000-01-01T00:00:00.000Z" });
    const roomy = await runDaily(Date.now() + 120_000);
    expect(roomy).toMatchObject({ checked: 2, failed: 1, skippedForDeadline: 0 });
    const [m2] = await db.select().from(schema.missions);
    expect(m2.liveSearchedAt).not.toBe("2000-01-01T00:00:00.000Z");
  });
});
