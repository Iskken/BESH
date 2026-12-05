import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { verifyLogin } from "@/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/auth/verify { username, code, client } → { token } to send as X-Lurk-Session. */
export const POST = handle(async (req: Request) => {
  const b = await parseBody(req, z.object({ username: z.string().min(1).max(40), code: z.string().min(4).max(10), client: z.enum(["web", "extension"]).default("web") }));
  return json(await verifyLogin(b.username, b.code, b.client), { req });
});
