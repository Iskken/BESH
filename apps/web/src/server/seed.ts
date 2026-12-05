import fs from "node:fs";
import path from "node:path";
import { FixtureCatalog } from "@lurk/shared";
import { getDb, schema } from "./db";
import { fixturesDir } from "./paths";
import { newId } from "./ids";

export interface LoadedCatalog {
  catalog: FixtureCatalog;
  file: string;
  placeholder: boolean;
}

/**
 * Load data/fixtures/offers.json if it exists, otherwise the placeholder file.
 * Dropping in a real offers.json needs no code changes.
 */
export function loadCatalog(): LoadedCatalog {
  const dir = fixturesDir();
  const real = path.join(dir, "offers.json");
  const placeholder = path.join(dir, "offers.placeholder.json");
  const file = fs.existsSync(real) ? real : placeholder;
  const isPlaceholder = file === placeholder;
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const parsed = FixtureCatalog.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid fixture catalog ${file}: ${parsed.error.message}`);
  }
  if (isPlaceholder && !process.env.LURK_QUIET) {
    const bar = "!".repeat(78);
    console.warn(
      `\n${bar}\n!!  USING PLACEHOLDER OFFERS (data/fixtures/offers.placeholder.json)\n` +
        `!!  These are NOT real products or prices. Add data/fixtures/offers.json (WP2)\n` +
        `!!  and run \`pnpm reset\` to load real offers.\n${bar}\n`,
    );
  }
  return { catalog: parsed.data, file, placeholder: isPlaceholder };
}

/** Wipe all tables and load the catalog. Used by `pnpm seed`, `pnpm reset` and /api/admin/reset. */
export function seedDatabase(): { offers: number; placeholder: boolean; file: string } {
  const db = getDb();
  const { catalog, file, placeholder } = loadCatalog();
  db.transaction((tx) => {
    tx.delete(schema.notifications).run();
    tx.delete(schema.feedback).run();
    tx.delete(schema.insights).run();
    tx.delete(schema.recommendations).run();
    tx.delete(schema.requirements).run();
    tx.delete(schema.missions).run();
    tx.delete(schema.captures).run();
    tx.delete(schema.priceObservations).run();
    tx.delete(schema.offers).run();
    let seq = 0;
    for (const o of catalog.offers) {
      tx.insert(schema.offers)
        .values({
          id: o.id,
          title: o.title,
          brand: o.brand ?? null,
          model: o.model ?? null,
          gtin: o.gtin ?? null,
          category: o.category,
          capabilities: o.capabilities,
          specs: o.specs ?? {},
          retailer: o.retailer,
          url: o.url,
          condition: o.condition,
          source: o.source,
          imageUrl: o.imageUrl ?? null,
          notes: o.notes ?? null,
        })
        .run();
      tx.insert(schema.priceObservations)
        .values({
          id: newId("obs"),
          offerId: o.id,
          price: o.price,
          shipping: o.shipping ?? null,
          inStock: o.inStock ?? null,
          observedAt: o.observedAt,
          source: o.source,
          seq: seq++,
        })
        .run();
    }
  });
  return { offers: catalog.offers.length, placeholder, file };
}

/** Seed automatically the first time the app opens an empty database. */
export function ensureSeeded(): void {
  const g = globalThis as unknown as { __lurkSeeded?: boolean };
  if (g.__lurkSeeded) return;
  const db = getDb();
  const any = db.select({ id: schema.offers.id }).from(schema.offers).limit(1).all();
  if (any.length === 0) seedDatabase();
  g.__lurkSeeded = true;
}
