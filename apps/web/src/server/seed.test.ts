import { beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests, schema } from "./db";
import { loadCatalog, seedDatabase } from "./seed";

describe("seed", () => {
  beforeEach(() => resetDbForTests());

  it("loads the catalog (placeholder when offers.json is absent)", () => {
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

  it("seeds offers and one observation each", () => {
    const r = seedDatabase();
    const db = getDb();
    expect(db.select().from(schema.offers).all()).toHaveLength(r.offers);
    expect(db.select().from(schema.priceObservations).all()).toHaveLength(r.offers);
  });

  it("keeps unknown shipping as null", () => {
    seedDatabase();
    const obs = getDb().select().from(schema.priceObservations).all();
    expect(obs.some((o) => o.shipping === null)).toBe(true);
  });
});
