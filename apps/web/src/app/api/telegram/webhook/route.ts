import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { getDb, schema } from "@/server/db";
import { handleUpdate } from "@/server/agent/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A message can start a product save (the store search then runs in the save's own pipeline). */
export const maxDuration = 300;

/** Telegram sends the secret we registered with setWebhook in this header; anything else is refused. */
function fromTelegram(req: Request): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const want = Buffer.from(secret);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * POST /api/telegram/webhook — Telegram's webhook for @lurkagentbot. Answers 200 at once and handles the
 * message after the response (an agent reply takes seconds). Telegram may deliver an update twice: each
 * update id is handled once.
 */
export async function POST(req: Request): Promise<Response> {
  if (!fromTelegram(req)) return new Response("unauthorized", { status: 401 });
  const update = await req.json().catch(() => null);
  if (!update || typeof update.update_id !== "number") return new Response("ok");
  const db = await getDb();
  const first = await db
    .insert(schema.settings)
    .values({ key: `tg_update:${update.update_id}`, value: new Date().toISOString() })
    .onConflictDoNothing()
    .returning({ key: schema.settings.key });
  if (first.length) after(() => handleUpdate(update));
  return new Response("ok");
}
