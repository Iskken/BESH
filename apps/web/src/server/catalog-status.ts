import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { ensureSeeded } from "./seed";

/** True when any offer in the DB is placeholder data (drives the global red banner). */
export async function catalogHasPlaceholders(): Promise<boolean> {
  await ensureSeeded();
  const db = await getDb();
  const [hit] = await db.select({ id: schema.offers.id }).from(schema.offers).where(eq(schema.offers.source, "placeholder")).limit(1);
  return !!hit;
}
