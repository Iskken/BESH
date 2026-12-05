import { after } from "next/server";
import { MissionActionInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { getMissionSummary } from "@/server/views";
import { apiUser, requireOwnMission } from "@/server/user";
import { missionAction } from "@/server/missions";
import { runMission } from "@/server/pipeline/mission";
import { offerProviderName } from "@/server/providers";
import { recheckNow } from "@/server/live/jobs";

export const runtime = "nodejs";
/** Recheck now fetches store pages after the response; give it room on Vercel. */
export const maxDuration = 60;
export const OPTIONS = async (req: Request) => preflight(req);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  await requireOwnMission(id, await apiUser());
  const input = await parseBody(req, MissionActionInput);
  const r = await missionAction(id, input);
  if (r.rerun != null) {
    // Live mode: "Recheck now" rechecks the tracked store pages and searches again before re-running.
    if (input.action === "recheck" && offerProviderName() === "live") after(() => recheckNow(id, r.rerun!).then(() => undefined));
    else after(() => runMission(id, r.rerun!));
  }
  return json({ mission: await getMissionSummary(id) }, { req });
});
