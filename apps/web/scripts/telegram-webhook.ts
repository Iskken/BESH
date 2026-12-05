/**
 * Point @lurkagentbot at the production webhook, or back to local polling.
 *   tsx scripts/telegram-webhook.ts set https://lurk-omega.vercel.app   (needs TELEGRAM_WEBHOOK_SECRET)
 *   tsx scripts/telegram-webhook.ts delete                             (then `pnpm agent:bot` works again)
 *   tsx scripts/telegram-webhook.ts info
 */
import "./env";
import { tg } from "../src/server/agent/telegram-bot";

const [cmd, base] = process.argv.slice(2);
if (cmd === "set") {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!base || !secret) throw new Error("Usage: set <https://your-app>; TELEGRAM_WEBHOOK_SECRET must be set");
  await tg("setWebhook", { url: `${base.replace(/\/$/, "")}/api/telegram/webhook`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: false });
} else if (cmd === "delete") {
  await tg("deleteWebhook", { drop_pending_updates: false });
} else if (cmd !== "info") {
  throw new Error("Usage: set <url> | delete | info");
}
const info = await tg("getWebhookInfo", {});
console.log(JSON.stringify({ url: info.url || "(none: local polling)", pending: info.pending_update_count, lastError: info.last_error_message ?? null }));
