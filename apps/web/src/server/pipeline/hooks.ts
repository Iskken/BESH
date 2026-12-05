import { runCrossMission } from "./cross-mission";
import { notifyForRecommendation } from "../notify";
import { logEvent } from "../log";
import { getDb, schema } from "../db";
import { eq } from "drizzle-orm";

/**
 * Steps that run after a recommendation is written (architecture §6.2):
 * cross-mission analysis (§6.5), then the notification policy (§6.6).
 */
export async function runAfterRecommendation(missionId: string, recommendationId: string): Promise<void> {
  try {
    const db = await getDb();
    const [m] = await db.select({ userId: schema.missions.userId }).from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
    if (m) await runCrossMission(m.userId);
  } catch (e) {
    logEvent("cross_mission.failed", { missionId, error: (e as Error).message });
  }
  try {
    await notifyForRecommendation(missionId, recommendationId);
  } catch (e) {
    logEvent("notify.failed", { missionId, error: (e as Error).message });
  }
}
