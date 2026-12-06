import { isCronAuthorized } from "@/server/live/cron-auth";
import { recheckDue } from "@/server/live/jobs";
import { backfillUsernames, runTick, sortUnsorted } from "@/server/agent/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Time the price recheck may take on each tick; the agent's checks get the rest. */
const RECHECK_BUDGET_MS = 120_000;

/**
 * GET /api/cron/agent — the agent's proactive checks for every user (recheck tracked store pages that are due,
 * every LIVE_RECHECK_HOURS (12), then sort new items, price lows, reminders, plans, goal nudges, check-ins).
 * Called every 5 minutes by GitHub Actions (.github/workflows/agent-tick.yml) with
 * `Authorization: Bearer $CRON_SECRET`; locally `pnpm agent:bot` runs the same checks every minute.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req)) return Response.json({ error: { code: "unauthorized", message: "Unauthorized" } }, { status: 401 });
  // Fresh prices first, so this tick's plan and nudges already see them. A failed recheck never stops the agent.
  const prices = await recheckDue(40, Date.now() + RECHECK_BUDGET_MS).catch(() => null);
  await backfillUsernames();
  await sortUnsorted();
  const users = await runTick();
  return Response.json({ ok: true, users: Object.keys(users).length, prices: prices && { checked: prices.checked, changed: prices.changed, failed: prices.failed } });
}
