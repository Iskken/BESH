import { beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests, schema } from "./db";
import { loadCatalog, seedDatabase } from "./seed";

describe("seed", () => {
  beforeEach(async () => await resetDbForTests());

  it("loads the catalog (placeholder when offers.json is absent)", async () => {
    const { catalog, placeholder } = loadCatalog();
    expect(catalog.offers.length).toBeGreaterThanOrEqual(20);
    if (placeholder) {
      for (const o of catalog.offers) {
        expect(o.source).toBe("placeholder");
        expect(o.url.startsWith("https://example.invalid/")).toBe(true);
        expect(o.title.startsWith("[PLACEHOLDER]")).toBe(true);
      }
    }
  });

  it("seeds offers and one observation each", async () => {
    const r = await seedDatabase();
    const db = await getDb();
    expect((await db.select().from(schema.offers))).toHaveLength(r.offers);
    expect((await db.select().from(schema.priceObservations))).toHaveLength(r.offers);
  });

  it("keeps unknown shipping as null", async () => {
    await seedDatabase();
    const obs = (await (await getDb()).select().from(schema.priceObservations));
    expect(obs.some((o) => o.shipping === null)).toBe(true);
  });
});
