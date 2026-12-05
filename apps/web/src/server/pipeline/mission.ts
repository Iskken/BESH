import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { interpretIntent } from "./intent";
import { nowIso } from "../ids";
import { logEvent } from "../log";

/**
 * Mission pipeline (architecture §6.2). WP4 stub: interprets intent only.
 * TODO(WP5): matching, ranking, decision table, explanation.
 */
export async function runMission(missionId: string, revision: number): Promise<void> {
  const db = getDb();
  const mission = db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).get();
  if (!mission || mission.revision !== revision) return;
  const capture = db.select().from(schema.captures).where(eq(schema.captures.id, mission.captureId)).get();
  if (!capture) return;
  try {
    const { intent } = await interpretIntent(capture);
    const now = db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).get();
    if (!now || now.revision !== revision || now.state === "paused" || now.state === "done") return;
    db.update(schema.missions)
      .set({ intent, intentRevision: revision, researchStatus: "ready", updatedAt: nowIso() })
      .where(eq(schema.missions.id, missionId))
      .run();
  } catch (e) {
    logEvent("mission.failed", { missionId, error: (e as Error).message });
    db.update(schema.missions).set({ researchStatus: "failed", updatedAt: nowIso() }).where(eq(schema.missions.id, missionId)).run();
  }
}
