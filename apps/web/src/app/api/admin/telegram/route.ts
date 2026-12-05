import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { setSetting } from "@/server/settings";
import { telegramConfigured, telegramEnabled } from "@/server/notify";

export const runtime = "nodejs";
export const OPTIONS = async (req: Request) => preflight(req);

export const GET = handle(async (req: Request) => json({ configured: telegramConfigured(), enabled: await telegramEnabled() }, { req }));

export const POST = handle(async (req: Request) => {
  const { enabled } = await parseBody(req, z.object({ enabled: z.boolean() }));
  await setSetting("telegram_enabled", enabled ? "on" : "off");
  return json({ configured: telegramConfigured(), enabled: await telegramEnabled() }, { req });
});
