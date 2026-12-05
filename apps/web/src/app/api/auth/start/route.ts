import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { startLogin } from "@/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/auth/start { username } — the bot sends a sign-in code to that Telegram account. */
export const POST = handle(async (req: Request) => {
  const { username } = await parseBody(req, z.object({ username: z.string().min(1).max(40) }));
  return json(await startLogin(username), { req });
});
