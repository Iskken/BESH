import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { canonicalizeUrl, createCapture } from "./captures";
import { getDb, resetDbForTests, schema } from "./db";
import { toCaptureView } from "./views";

const base = { url: "https://shop.example/p/1?utm_source=x#top", title: "Thing", extraction: {}, idempotencyKey: "key-12345678" };

describe("captures", () => {
  beforeEach(async () => await resetDbForTests());

  it("canonicalises URLs", async () => {
    expect(canonicalizeUrl("https://Shop.Example/p/1/?utm_source=x&id=2#h")).toBe("https://shop.example/p/1?id=2");
  });

  it("creates exactly one mission per idempotency key", async () => {
    const a = await createCapture({ ...base, price: 12990, currency: "HUF" });
    const b = await createCapture({ ...base, price: 12990, currency: "HUF" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.missionId).toBe(a.missionId);
    expect((await (await getDb()).select().from(schema.missions))).toHaveLength(1);
  });

  it("stores non-HUF prices as unknown with a warning", async () => {
    const r = await createCapture({ ...base, price: 50, currency: "EUR" });
    expect(r.warnings[0]).toContain("EUR");
    expect((await (await getDb()).select().from(schema.captures))[0]?.price).toBeNull();
  });

  it("starts the mission as active + researching", async () => {
    await createCapture(base);
    const m = (await (await getDb()).select().from(schema.missions))[0];
    expect(m?.state).toBe("active");
    expect(m?.researchStatus).toBe("researching");
  });

  it("stores page details and returns them in the capture view", async () => {
    const details = { description: "Compact drill.", availability: "in_stock" as const, rating: 4.5, reviewCount: 41, images: ["https://cdn.example/a.jpg"] };
    await createCapture({ ...base, imageUrl: "https://cdn.example/a.jpg", details });
    const row = (await (await getDb()).select().from(schema.captures))[0]!;
    expect(toCaptureView(row).details).toEqual(details);
  });

  it("keeps details null when the extension sent none", async () => {
    await createCapture(base);
    expect(toCaptureView((await (await getDb()).select().from(schema.captures))[0]!).details).toBeNull();
  });
});

describe("captures: the saved page is tracked (WP10)", () => {
  beforeEach(async () => await resetDbForTests());

  it("creates a captured offer, a first observation and an original tracked row", async () => {
    const r = await createCapture({ ...base, title: "Garmin Venu 3", brand: "Garmin", gtin: "0753759314743", price: 131990, currency: "HUF", details: { availability: "in_stock" } });
    const db = await getDb();
    const [offer] = await db.select().from(schema.offers).where(eq(schema.offers.source, "captured"));
    expect(offer).toMatchObject({ title: "Garmin Venu 3", canonicalUrl: "https://shop.example/p/1", gtin: "0753759314743" });
    const obs = await db.select().from(schema.priceObservations).where(eq(schema.priceObservations.offerId, offer.id));
    expect(obs).toMatchObject([{ price: 131990, shipping: null, inStock: true, source: "captured" }]);
    const tracked = await db.select().from(schema.trackedOffers);
    expect(tracked).toMatchObject([{ missionId: r.missionId, offerId: offer.id, role: "original", status: "ok", failCount: 0 }]);
  });

  it("a non-HUF price gives a tracked offer with no observation (unknown, not 0)", async () => {
    await createCapture({ ...base, price: 50, currency: "EUR" });
    const db = await getDb();
    const [offer] = await db.select().from(schema.offers).where(eq(schema.offers.source, "captured"));
    expect(await db.select().from(schema.priceObservations).where(eq(schema.priceObservations.offerId, offer.id))).toHaveLength(0);
    expect(await db.select().from(schema.trackedOffers)).toHaveLength(1);
  });

  it("the same key twice tracks the page once", async () => {
    await createCapture(base);
    await createCapture(base);
    const db = await getDb();
    expect(await db.select().from(schema.trackedOffers)).toHaveLength(1);
    expect(await db.select().from(schema.offers).where(eq(schema.offers.source, "captured"))).toHaveLength(1);
  });
});
