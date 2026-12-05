import { runCrossMission } from "./cross-mission";
import { notifyForRecommendation } from "../notify";
import { logEvent } from "../log";

/**
 * Steps that run after a recommendation is written (architecture §6.2):
 * cross-mission analysis (§6.5), then the notification policy (§6.6).
 */
export async function runAfterRecommendation(missionId: string, recommendationId: string): Promise<void> {
  try {
    await runCrossMission();
  } catch (e) {
    logEvent("cross_mission.failed", { missionId, error: (e as Error).message });
  }
  try {
    await notifyForRecommendation(missionId, recommendationId);
  } catch (e) {
    logEvent("notify.failed", { missionId, error: (e as Error).message });
  }
}
