import { after } from "next/server";
import { MissionPatch } from "@lurk/shared";
import { HttpError, handle, json, parseBody, preflight } from "@/server/api/http";
import { getMissionDetail, getMissionSummary } from "@/server/views";
import { patchMission } from "@/server/missions";
import { runMission } from "@/server/pipeline/mission";
import { apiUser, requireOwnMission } from "@/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireOwnMission(id, await apiUser());
  const d = await getMissionDetail(id);
  if (!d) throw new HttpError(404, "not_found", "Mission not found");
  return json(d, { req });
});

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireOwnMission(id, await apiUser());
  const r = await patchMission(id, await parseBody(req, MissionPatch));
  if (r.rerun != null) after(() => runMission(id, r.rerun!));
  return json({ mission: await getMissionSummary(id) }, { req });
});
