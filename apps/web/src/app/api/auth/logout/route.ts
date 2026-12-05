import { handle, json, preflight } from "@/server/api/http";
import { logout, SESSION_HEADER } from "@/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/auth/logout — end this session. */
export const POST = handle(async (req: Request) => {
  await logout(req.headers.get(SESSION_HEADER));
  return json({ ok: true }, { req });
});
