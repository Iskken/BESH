import { after } from "next/server";
import { CaptureInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { createCapture } from "@/server/captures";
import { runMission } from "@/server/pipeline/mission";
import { requireUser } from "@/server/user";

export const runtime = "nodejs";

export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/captures — respond as soon as the row is written; research runs after the response. */
export const POST = handle(async (req: Request) => {
  // The extension must be signed in (Sign in with Telegram); there is no default account.
  const userId = await requireUser();
  const input = await parseBody(req, CaptureInput);
  const r = await createCapture(input, userId);
  if (r.created) after(() => runMission(r.missionId, r.revision));
  return json({ missionId: r.missionId, captureId: r.captureId, warnings: r.warnings }, { status: r.created ? 201 : 200, req });
});
