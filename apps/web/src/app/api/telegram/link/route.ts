import { handle, json, preflight } from "@/server/api/http";
import { createTelegramLink } from "@/server/accounts";
import { requireUser } from "@/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/telegram/link → { url }: a t.me link that connects the user's Telegram to this account (15 minutes, once). */
export const POST = handle(async (req: Request) => {
  const bot = (process.env.TELEGRAM_BOT_USERNAME?.trim() || "lurkagentbot").replace(/^@/, "");
  return json(await createTelegramLink(await requireUser(), bot), { req });
});
