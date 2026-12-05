import { eq } from "drizzle-orm";
import { canonicalizeUrl, type CaptureInput } from "@lurk/shared";

export { canonicalizeUrl };
import { getDb, isUniqueViolation, schema } from "./db";
import { ensureSeeded } from "./seed";
import { newId, nowIso } from "./ids";
import { currentUserId } from "./user";

export interface CaptureResult {
  created: boolean;
  missionId: string;
  captureId: string;
  revision: number;
  warnings: string[];
}

/**
 * Insert capture + mission (state=active, research_status=researching).
 * Same idempotencyKey → return the existing mission, don't create a second one.
 */
export async function createCapture(input: CaptureInput, forUserId?: string): Promise<CaptureResult> {
  await ensureSeeded();
  const db = await getDb();
  const [existing] = await db.select().from(schema.captures).where(eq(schema.captures.idempotencyKey, input.idempotencyKey)).limit(1);
  if (existing) {
    const [m] = await db.select().from(schema.missions).where(eq(schema.missions.captureId, existing.id)).limit(1);
    if (m) return { created: false, missionId: m.id, captureId: existing.id, revision: m.revision, warnings: [] };
  }

  const warnings: string[] = [];
  let price: number | null = input.price ?? null;
  const currency = input.currency?.trim().toUpperCase() || null;
  if (price != null && currency && currency !== "HUF") {
    warnings.push(`Price was in ${currency}; only HUF is supported, so the captured price is stored as unknown.`);
    price = null;
  }
  if (price == null && !warnings.length) warnings.push("No price was found on the page; it's stored as unknown.");
  if (!input.brand && !input.model && !input.gtin) warnings.push("No brand, model or GTIN found; exact matching may be weak.");

  const now = nowIso();
  const userId = forUserId ?? (await currentUserId());
  const captureId = newId("cap");
  const missionId = newId("mis");
  try {
    await insertCaptureAndMission();
  } catch (e) {
    // Concurrent request with the same key won the race: return its mission.
    if (isUniqueViolation(e)) {
      const [again] = await db.select().from(schema.captures).where(eq(schema.captures.idempotencyKey, input.idempotencyKey)).limit(1);
      const [m] = again ? await db.select().from(schema.missions).where(eq(schema.missions.captureId, again.id)).limit(1) : [];
      if (again && m) return { created: false, missionId: m.id, captureId: again.id, revision: m.revision, warnings: [] };
    }
    throw e;
  }
  return { created: true, missionId, captureId, revision: 1, warnings };

  function insertCaptureAndMission() {
  return db.transaction(async (tx) => {
    await tx.insert(schema.captures)
      .values({
        id: captureId,
        userId,
        url: input.url,
        canonicalUrl: canonicalizeUrl(input.url),
        title: input.title.trim(),
        brand: input.brand?.trim() || null,
        model: input.model?.trim() || null,
        gtin: input.gtin?.trim() || null,
        imageUrl: input.imageUrl?.trim() || null,
        price,
        currency: price != null ? "HUF" : currency,
        rawComment: input.comment?.trim() || null,
        details: input.details ?? null,
        extraction: input.extraction ?? {},
        idempotencyKey: input.idempotencyKey,
        createdAt: now,
      });
    await tx.insert(schema.missions)
      .values({
        id: missionId,
        userId,
        captureId,
        state: "active",
        researchStatus: "researching",
        revision: 1,
        createdAt: now,
        updatedAt: now,
      });
  });
  }
}
