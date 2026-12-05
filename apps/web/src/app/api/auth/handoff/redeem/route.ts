import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { redeemHandoff } from "@/server/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/auth/handoff/redeem { code } → { token, userId }: the website's own session on the extension's account. */
export const POST = handle(async (req: Request) => {
  const b = await parseBody(req, z.object({ code: z.string().min(16).max(64) }));
  return json(await redeemHandoff(b.code), { req });
});
