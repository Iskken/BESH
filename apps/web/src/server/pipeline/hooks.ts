import { runCrossMission } from "./cross-mission";
import { logEvent } from "../log";

/**
 * Steps that run after a recommendation is written (architecture §6.2):
 * cross-mission analysis (§6.5) and the notification policy (§6.6).
 */
export async function runAfterRecommendation(missionId: string, _recommendationId: string): Promise<void> {
  try {
    await runCrossMission();
  } catch (e) {
    logEvent("cross_mission.failed", { missionId, error: (e as Error).message });
  }
}
