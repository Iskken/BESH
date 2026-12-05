import { isCronAuthorized } from "@/server/live/cron-auth";
import { runDaily } from "@/server/live/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Vercel Hobby maximum (fluid compute). The job stops 10 s before it and leaves the rest for tomorrow. */
export const maxDuration = 300;

/** GET /api/cron/daily — the once-a-day Vercel Cron (Hobby plan): recheck tracked pages, then rediscover. */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req)) return Response.json({ error: { code: "unauthorized", message: "Unauthorized" } }, { status: 401 });
  const summary = await runDaily(Date.now() + (maxDuration - 10) * 1000);
  return Response.json(summary);
}
