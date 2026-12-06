import { prioritize } from "@/server/agent/priority";
import { loadContext } from "@/server/agent/context";
import { logEvent } from "@/server/log";
import { onItemSaved } from "@/server/agent/instant";
import { after } from "next/server";
import { CaptureInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { createCapture } from "@/server/captures";
import { cleanCaptureTitle } from "@/server/capture-title";
import { offerProviderName } from "@/server/providers";
import { supportedStore } from "@/server/live/stores";
import { runMission } from "@/server/pipeline/mission";
import { requireUser } from "@/server/user";

export const runtime = "nodejs";
/** After saving, the pipeline searches the stores (1–3 minutes with the product search). */
export const maxDuration = 300;

export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/captures — respond as soon as the row is written; research runs after the response. */
export const POST = handle(async (req: Request) => {
  // The extension must be signed in (Sign in with Telegram); there is no default account.
  const userId = await requireUser();
  const parsed = await parseBody(req, CaptureInput);
  const input = { ...parsed, title: cleanCaptureTitle(parsed.title, parsed.url) };
  // Live mode: only a supported store's page is tracked; any other page is the starting point for a search.
  const r = await createCapture(input, { userId, trackPage: offerProviderName() !== "live" || !!supportedStore(input.url) });
  if (r.created)
    after(async () => {
      // Sort it right away (don't wait for the 5-minute agent check), then the budget warning (seconds),
      // then the store search (minutes), which sends its own follow-up.
      await prioritize(await loadContext(userId)).catch((e) => logEvent("agent.prioritize_failed", { error: String(e).slice(0, 200) }));
      await onItemSaved(userId, r.missionId);
      await runMission(r.missionId, r.revision);
    });
  return json({ missionId: r.missionId, captureId: r.captureId, warnings: r.warnings }, { status: r.created ? 201 : 200, req });
});
