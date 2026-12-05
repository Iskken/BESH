import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { migrationsDir } from "../paths";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

interface DbHolder {
  db: Db;
  close: () => Promise<void>;
}

const g = globalThis as unknown as { __lurkDb?: Promise<DbHolder>; __lurkSeeded?: boolean };

/** Tests (LURK_DB=memory) use an in-process PGlite; everything else uses Neon via DATABASE_URL. */
const inMemory = () => process.env.LURK_DB === "memory";

async function open(): Promise<DbHolder> {
  if (inMemory()) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const { migrate: migratePglite } = await import("drizzle-orm/pglite/migrator");
    const client = new PGlite();
    const db = drizzlePglite(client, { schema });
    await migratePglite(db, { migrationsFolder: migrationsDir() });
    return { db: db as unknown as Db, close: () => client.close() };
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Run `neon env pull` in apps/web (or set LURK_DB=memory).");
  // Serverless-friendly: few connections, released quickly (Neon's pooled endpoint does the pooling).
  const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
  // Cold starts can overlap: serialize migrations with a session advisory lock on a DIRECT connection
  // (session locks aren't safe through the PgBouncer pooled endpoint). Without one, migrate unlocked.
  const direct = process.env.DATABASE_URL_UNPOOLED;
  if (direct) {
    const client = new pg.Client({ connectionString: direct, connectionTimeoutMillis: 10_000 });
    await client.connect();
    try {
      await client.query("select pg_advisory_lock(7151001)");
      await migrate(drizzle(client, { schema }), { migrationsFolder: migrationsDir() });
    } finally {
      await client.end().catch(() => undefined); // ending the session releases the lock
    }
  } else {
    await migrate(drizzle(pool, { schema }), { migrationsFolder: migrationsDir() });
  }
  const db = drizzle(pool, { schema });
  return { db: db as unknown as Db, close: () => pool.end() };
}

/** Open (and migrate) the database. Singleton per process, survives Next HMR. */
export async function getDb(): Promise<Db> {
  if (!g.__lurkDb) {
    g.__lurkDb = open();
    g.__lurkDb.catch(() => (g.__lurkDb = undefined));
  }
  return (await g.__lurkDb).db;
}

export async function closeDb(): Promise<void> {
  const h = g.__lurkDb;
  g.__lurkDb = undefined;
  if (h) await (await h).close();
}

/** Tests only: drop the singleton so the next getDb() starts from an empty in-memory DB. */
export async function resetDbForTests(): Promise<void> {
  await closeDb();
  g.__lurkSeeded = undefined;
}

/** Host of the database in use, for script output (never the full URL: it holds the password). */
export function dbLabel(): string {
  if (inMemory()) return "in-memory PGlite";
  try {
    return new URL(process.env.DATABASE_URL ?? "").host || "(DATABASE_URL unset)";
  } catch {
    return "(DATABASE_URL invalid)";
  }
}

/** Unique-constraint violation (Postgres 23505), unwrapping drizzle's query error. */
export function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

export { schema };
