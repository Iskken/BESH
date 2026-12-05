import { isCronAuthorized } from "@/server/live/cron-auth";
import { backfillUsernames, runTick, sortUnsorted } from "@/server/agent/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/agent — the agent's proactive checks for every user (sort new items, price lows, reminders,
 * goal nudges, check-ins). Called every 5 minutes by GitHub Actions (.github/workflows/agent-tick.yml) with
 * `Authorization: Bearer $CRON_SECRET`; locally `pnpm agent:bot` runs the same checks every minute.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req)) return Response.json({ error: { code: "unauthorized", message: "Unauthorized" } }, { status: 401 });
  await backfillUsernames();
  await sortUnsorted();
  const users = await runTick();
  return Response.json({ ok: true, users: Object.keys(users).length });
}
