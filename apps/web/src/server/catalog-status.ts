import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { ensureSeeded } from "./seed";

/** True when any offer in the DB is placeholder data (drives the global red banner). */
export function catalogHasPlaceholders(): boolean {
  ensureSeeded();
  return !!getDb().select({ id: schema.offers.id }).from(schema.offers).where(eq(schema.offers.source, "placeholder")).limit(1).get();
}
