import "./env";
import pg from "pg";
import { getTableName } from "drizzle-orm";
import { closeDb, dbLabel, schema } from "../src/server/db";
import { seedDatabase } from "../src/server/seed";

// Full reset: drop Lurk's tables and the migration history, then migrate + seed from scratch.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Run `neon env pull` in apps/web.");
const tables = Object.values(schema).filter((t) => typeof t === "object").map((t) => `"${getTableName(t as Parameters<typeof getTableName>[0])}"`);
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query(`DROP TABLE IF EXISTS ${tables.join(", ")} CASCADE`);
await client.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
await client.end();

const r = await seedDatabase();
console.log(`Reset ${dbLabel()}: ${r.offers} offers from ${r.file}`);
if (r.placeholder) console.warn("WARNING: placeholder offers loaded — not real data.");
await closeDb();
