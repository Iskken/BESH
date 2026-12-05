import { after } from "next/server";
import { CaptureInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { createCapture } from "@/server/captures";
import { offerProviderName } from "@/server/providers";
import { supportedStore } from "@/server/live/stores";
import { runMission } from "@/server/pipeline/mission";

export const runtime = "nodejs";
/** The live search runs after the response (SerpApi + store pages, ~30 s). */
/** After saving, the pipeline searches the stores (1–3 minutes with the product search). */
export const maxDuration = 300;

export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/captures — respond as soon as the row is written; research runs after the response. */
export const POST = handle(async (req: Request) => {
  const input = await parseBody(req, CaptureInput);
  // Live mode: only a supported store's page is tracked; any other page is the starting point for a search.
  const r = await createCapture(input, { trackPage: offerProviderName() !== "live" || !!supportedStore(input.url) });
  if (r.created) after(() => runMission(r.missionId, r.revision));
  return json({ missionId: r.missionId, captureId: r.captureId, warnings: r.warnings }, { status: r.created ? 201 : 200, req });
});
