import { after } from "next/server";
import { MissionFeedbackInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { getMissionSummary } from "@/server/views";
import { apiUser, requireOwnMission } from "@/server/user";
import { missionFeedback } from "@/server/missions";
import { runMission } from "@/server/pipeline/mission";

export const runtime = "nodejs";
export const OPTIONS = async (req: Request) => preflight(req);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  await requireOwnMission(id, await apiUser());
  const r = await missionFeedback(id, await parseBody(req, MissionFeedbackInput));
  if (r.rerun != null) after(() => runMission(id, r.rerun!));
  return json({ mission: await getMissionSummary(id) }, { req });
});
