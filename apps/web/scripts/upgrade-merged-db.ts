/**
 * One-time upgrade for a database that ran the lurk branch's migrations (live tracking) but not main's
 * (agent, users). Drizzle applies only migrations newer than the last one a database ran, so main's
 * 0001_agent_tables and 0002_multi_user would be skipped there. This applies them once (in a transaction,
 * only when `users` is missing), then runs the normal migrator for the rest (0006 is idempotent).
 * Usage: DATABASE_URL=… tsx scripts/upgrade-merged-db.ts
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import "./env";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const dir = path.join(import.meta.dirname, "..", "drizzle");
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const { rows } = await client.query(`select to_regclass('public.users') as users, to_regclass('public.tracked_offers') as tracked`);
  console.log(`before: users table ${rows[0].users ? "present" : "missing"}, tracked_offers ${rows[0].tracked ? "present" : "missing"}`);
  if (!rows[0].users) {
    await client.query("begin");
    for (const f of ["0001_agent_tables.sql", "0002_multi_user.sql"]) {
      for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await client.query(stmt);
      console.log(`applied ${f}`);
    }
    await client.query("commit");
  }
  await migrate(drizzle(client), { migrationsFolder: dir });
  const after = await client.query(`select count(*)::int as n from drizzle.__drizzle_migrations`);
  const tables = await client.query(`select table_name from information_schema.tables where table_schema='public' order by 1`);
  console.log(`migrations recorded: ${after.rows[0].n}`);
  console.log(`tables: ${tables.rows.map((r) => r.table_name).join(" ")}`);
  const users = await client.query(`select id, name from users`);
  const owned = await client.query(`select user_id, count(*)::int as n from missions group by 1`);
  console.log(`users: ${JSON.stringify(users.rows)}; missions by user: ${JSON.stringify(owned.rows)}`);
} catch (e) {
  await client.query("rollback").catch(() => undefined);
  throw e;
} finally {
  await client.end();
}
