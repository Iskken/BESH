import { after } from "next/server";
import { InsightFeedbackInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { insightFeedback } from "@/server/insights";
import { runMission } from "@/server/pipeline/mission";

export const runtime = "nodejs";
export const OPTIONS = async (req: Request) => preflight(req);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const r = await insightFeedback(id, await parseBody(req, InsightFeedbackInput));
  if (r.rerun.length) after(async () => { for (const x of r.rerun) await runMission(x.missionId, x.revision); });
  return json({ insight: r.insight, affectedMissions: r.rerun.map((x) => x.missionId) }, { req });
});
