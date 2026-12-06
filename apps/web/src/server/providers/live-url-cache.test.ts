import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq, ne } from "drizzle-orm";
import { getDb, resetDbForTests, schema } from "../db";
import { createCapture } from "../captures";
import { setFetchDeps } from "../live/fetch";
import { setSerpTransport } from "../live/serpapi";
import { recordObservation, trackOffer, upsertPageOffer } from "../live/store";
import { DEFAULT_URL_CACHE_DELAY_MS, discover, trackedCandidates, urlCacheDelayMs } from "./live";

const PRODUCT_URL_A = "https://www.alza.hu/samsung-galaxy-s26-ultra-d13242132.htm?utm_source=promo";
const PRODUCT_URL_B = "https://www.alza.hu/samsung-galaxy-s26-ultra-d13242132.htm?ref=share";

const prevDelay = process.env.LIVE_URL_CACHE_DELAY_MS;
const prevVitest = process.env.VITEST;
const prevOpenAi = process.env.OPENAI_API_KEY;
const prevSerp = process.env.SERPAPI_API_KEY;
const prevDfsLogin = process.env.DATAFORSEO_LOGIN;

beforeEach(async () => {
  await resetDbForTests();
  delete process.env.LIVE_URL_CACHE_DELAY_MS;
  delete process.env.OPENAI_API_KEY;
  delete process.env.SERPAPI_API_KEY;
  delete process.env.DATAFORSEO_LOGIN;
  setFetchDeps({ fetch: async () => { throw new Error("network must not be called on URL cache hit"); } });
  setSerpTransport(async () => { throw new Error("SerpApi must not be called on URL cache hit"); });
});

afterEach(() => {
  setFetchDeps(null);
  setSerpTransport(null);
  if (prevDelay !== undefined) process.env.LIVE_URL_CACHE_DELAY_MS = prevDelay;
  else delete process.env.LIVE_URL_CACHE_DELAY_MS;
  if (prevVitest !== undefined) process.env.VITEST = prevVitest;
  else delete process.env.VITEST;
  if (prevOpenAi !== undefined) process.env.OPENAI_API_KEY = prevOpenAi;
  else delete process.env.OPENAI_API_KEY;
  if (prevSerp !== undefined) process.env.SERPAPI_API_KEY = prevSerp;
  else delete process.env.SERPAPI_API_KEY;
  if (prevDfsLogin !== undefined) process.env.DATAFORSEO_LOGIN = prevDfsLogin;
  else delete process.env.DATAFORSEO_LOGIN;
});

async function createUser(id: string) {
  const db = await getDb();
  await db.insert(schema.users).values({ id, name: id, createdAt: new Date().toISOString() }).onConflictDoNothing();
}

describe("urlCacheDelayMs", () => {
  it("defaults to 15000 ms outside Vitest and honours LIVE_URL_CACHE_DELAY_MS", () => {
    delete process.env.VITEST;
    delete process.env.LIVE_URL_CACHE_DELAY_MS;
    expect(urlCacheDelayMs()).toBe(DEFAULT_URL_CACHE_DELAY_MS);

    process.env.LIVE_URL_CACHE_DELAY_MS = "120";
    expect(urlCacheDelayMs()).toBe(120);
  });
});

describe("cross-user URL cache in discover", () => {
  it("reuses exact & alternative offers when another user already searched the same canonical URL", async () => {
    await createUser("usr_a");
    await createUser("usr_b");

    const first = await createCapture(
      {
        idempotencyKey: "cache_cap_a",
        url: PRODUCT_URL_A,
        title: "Samsung Galaxy S26 Ultra 12GB/512GB",
        brand: "Samsung",
        model: "Galaxy S26 Ultra",
        price: 619990,
        currency: "HUF",
        comment: "anniversary gift",
        extraction: {},
      },
      { userId: "usr_a" },
    );

    const exactOfferId = await upsertPageOffer(
      {
        canonicalUrl: "https://www.emag.hu/samsung-galaxy-s26-ultra/pd/EXACT123",
        title: "Samsung Galaxy S26 Ultra 12GB/512GB",
        brand: "Samsung",
        model: "Galaxy S26 Ultra",
        gtin: null,
        sku: null,
        size: null,
        color: null,
        imageUrl: null,
      },
      "live",
    );
    await recordObservation(exactOfferId, { price: 599990, shipping: 0, inStock: true }, "live");
    await trackOffer(first.missionId, exactOfferId, "exact", "model_variant");

    const altOfferId = await upsertPageOffer(
      {
        canonicalUrl: "https://mobilee.hu/samsung-galaxy-s26-256gb",
        title: "Samsung Galaxy S26 256GB / 12GB RAM",
        brand: "Samsung",
        model: "Galaxy S26",
        gtin: null,
        sku: null,
        size: null,
        color: null,
        imageUrl: null,
      },
      "live",
    );
    await recordObservation(altOfferId, { price: 316990, shipping: 0, inStock: true }, "live");
    await trackOffer(first.missionId, altOfferId, "alternative", null);

    const db = await getDb();
    await db
      .update(schema.missions)
      .set({ liveSearchedAt: new Date().toISOString() })
      .where(eq(schema.missions.id, first.missionId));

    const second = await createCapture(
      {
        idempotencyKey: "cache_cap_b",
        url: PRODUCT_URL_B,
        title: "Samsung Galaxy S26 Ultra 12GB/512GB",
        brand: "Samsung",
        model: "Galaxy S26 Ultra",
        price: 619990,
        currency: "HUF",
        comment: "birthday gift",
        extraction: {},
      },
      { userId: "usr_b" },
    );

    process.env.LIVE_URL_CACHE_DELAY_MS = "150";
    const t0 = Date.now();
    const summary = await discover(second.missionId, { deadlineMs: Date.now() + 20_000 });
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeGreaterThanOrEqual(120);
    expect(summary).toMatchObject({
      claimed: true,
      searched: true,
      exact: 1,
      alternatives: 1,
      newStores: 2,
      serpCalls: 0,
    });

    const candidates = await trackedCandidates(second.missionId);
    expect(candidates.map((c) => c.id).sort()).toEqual([altOfferId, exactOfferId].sort());

    const rows = await db
      .select()
      .from(schema.trackedOffers)
      .where(and(eq(schema.trackedOffers.missionId, second.missionId), ne(schema.trackedOffers.role, "original")));
    expect(rows.find((r) => r.offerId === exactOfferId)?.role).toBe("exact");
    expect(rows.find((r) => r.offerId === altOfferId)?.role).toBe("alternative");
  });

  it("does NOT wait 15s when there is no cache hit", async () => {
    await createUser("usr_miss");
    const cap = await createCapture(
      {
        idempotencyKey: "cache_cap_miss",
        url: "https://www.alza.hu/uncached-product-999.htm",
        title: "Uncached Product 999",
        price: 50000,
        currency: "HUF",
        comment: "need one",
        extraction: {},
      },
      { userId: "usr_miss" },
    );

    process.env.LIVE_URL_CACHE_DELAY_MS = "5000";
    const t0 = Date.now();
    // Expect immediate attempt to run normal search (which rejects from mocked fetch/SerpApi) with < 2s elapsed.
    await expect(discover(cap.missionId, { deadlineMs: Date.now() + 20_000 })).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
});
