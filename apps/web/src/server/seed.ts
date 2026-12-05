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
export async function seedDatabase(): Promise<{ offers: number; placeholder: boolean; file: string }> {
  const db = await getDb();
  const { catalog, file, placeholder } = loadCatalog();
  await db.transaction(async (tx) => {
    await tx.delete(schema.itemPriorities);
    await tx.delete(schema.chatMessages);
    await tx.delete(schema.userMemory);
    await tx.delete(schema.userPreferences);
    await tx.delete(schema.notifications);
    await tx.delete(schema.trackedOffers);
    await tx.delete(schema.unverifiedOffers);
    await tx.delete(schema.feedback);
    await tx.delete(schema.insights);
    await tx.delete(schema.recommendations);
    await tx.delete(schema.requirements);
    await tx.delete(schema.missions);
    await tx.delete(schema.captures);
    await tx.delete(schema.priceObservations);
    await tx.delete(schema.offers);
    if (!catalog.offers.length) return;
    await tx.insert(schema.offers).values(
      catalog.offers.map((o) => ({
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
      })),
    );
    await tx.insert(schema.priceObservations).values(
      catalog.offers.map((o, seq) => ({
        id: newId("obs"),
        offerId: o.id,
        price: o.price,
        shipping: o.shipping ?? null,
        inStock: o.inStock ?? null,
        observedAt: o.observedAt,
        source: o.source,
        seq,
      })),
    );
  });
  return { offers: catalog.offers.length, placeholder, file };
}

/** Seed automatically the first time the app opens an empty database. */
export async function ensureSeeded(): Promise<void> {
  const g = globalThis as unknown as { __lurkSeeded?: boolean };
  if (g.__lurkSeeded) return;
  const db = await getDb();
  const any = await db.select({ id: schema.offers.id }).from(schema.offers).limit(1);
  if (any.length === 0) await seedDatabase();
  g.__lurkSeeded = true;
}
