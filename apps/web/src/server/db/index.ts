import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";
import { dbPath, migrationsDir } from "../paths";

export type Db = BetterSQLite3Database<typeof schema>;

interface DbHolder {
  db: Db;
  sqlite: Database.Database;
}

const g = globalThis as unknown as { __lurkDb?: DbHolder; __lurkSeeded?: boolean };

/** Open (and migrate) the SQLite database. Singleton per process, survives Next HMR. */
export function getDb(): Db {
  if (!g.__lurkDb) {
    const sqlite = new Database(dbPath());
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: migrationsDir() });
    g.__lurkDb = { db, sqlite };
  }
  return g.__lurkDb.db;
}

export function closeDb(): void {
  if (g.__lurkDb) {
    g.__lurkDb.sqlite.close();
    g.__lurkDb = undefined;
  }
}

/** Tests only: drop the singleton so the next getDb() starts from an empty :memory: DB. */
export function resetDbForTests(): void {
  closeDb();
  g.__lurkSeeded = undefined;
}

export { schema };
