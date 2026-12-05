import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { ensureSeeded } from "./seed";
import { offerProviderName } from "./providers";

/** True when any offer in the DB is placeholder data (drives the global red banner). */
export async function catalogHasPlaceholders(): Promise<boolean> {
  // Live mode never shows fixture offers, so the placeholder banner only applies to fixture mode.
  if (offerProviderName() === "live") return false;
  await ensureSeeded();
  const db = await getDb();
  const [hit] = await db.select({ id: schema.offers.id }).from(schema.offers).where(eq(schema.offers.source, "placeholder")).limit(1);
  return !!hit;
}
