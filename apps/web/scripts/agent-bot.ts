// Lurk agent on Telegram, LOCAL mode: long polling plus the proactive checks every minute.
//   pnpm agent:bot
// In production the same handler runs as a webhook (/api/telegram/webhook) and the checks run from
// /api/cron/agent. A bot with a webhook set can't be polled (Telegram answers 409): remove the webhook
// first (`tsx scripts/telegram-webhook.ts delete`) to run this locally.
import "./env";
import { dbLabel } from "../src/server/db";
import { chooseProvider } from "../src/server/llm";
import { backfillUsernames, handleUpdate, runTick, sortUnsorted, tg } from "../src/server/agent/telegram-bot";

if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) {
  console.error("Set TELEGRAM_BOT_TOKEN in apps/web/.env.local (the whole string, digits:letters).");
  process.exit(1);
}
const TICK_MS = Number(process.env.AGENT_TICK_SECONDS ?? 60) * 1000;
const tickSafely = () => runTick().catch((e) => console.error("[tick] failed:", (e as Error).message));

console.log(`Lurk agent bot · database ${dbLabel()} · AI ${chooseProvider().provider} (${chooseProvider().reason}) · checks every ${TICK_MS / 1000}s`);
await backfillUsernames();
await sortUnsorted();
await tickSafely();
setInterval(tickSafely, TICK_MS);

let offset = 0;
for (;;) {
  try {
    const updates: any[] = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
    for (const u of updates) {
      offset = u.update_id + 1;
      if (u.message?.text) console.log(`> [${u.message.chat.id}] ${u.message.text}`);
      await handleUpdate(u);
    }
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 409) {
      console.error("Telegram says another process is reading this bot (a webhook or another poller). Stop it, then restart. Retrying in 10s.");
      await new Promise((r) => setTimeout(r, 10_000));
    } else {
      console.error("getUpdates failed:", (e as Error).message);
      await new Promise((r) => setTimeout(r, 3_000));
    }
  }
}
