import { handle, json, preflight } from "@/server/api/http";
import { listInsights } from "@/server/insights";
import { runCrossMission } from "@/server/pipeline/cross-mission";
import { currentUserId } from "@/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

export const GET = handle(async (req: Request) => json({ insights: await listInsights() }, { req }));

/** On-demand re-analysis from the insights panel. */
export const POST = handle(async (req: Request) => {
  await runCrossMission(await currentUserId());
  return json({ insights: await listInsights() }, { req });
});
