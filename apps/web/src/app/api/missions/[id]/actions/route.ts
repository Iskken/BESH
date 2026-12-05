import { after } from "next/server";
import { MissionActionInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { getMissionSummary } from "@/server/views";
import { missionAction } from "@/server/missions";
import { runMission } from "@/server/pipeline/mission";

export const runtime = "nodejs";
export const OPTIONS = async (req: Request) => preflight(req);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const r = await missionAction(id, await parseBody(req, MissionActionInput));
  if (r.rerun != null) after(() => runMission(id, r.rerun!));
  return json({ mission: await getMissionSummary(id) }, { req });
});
