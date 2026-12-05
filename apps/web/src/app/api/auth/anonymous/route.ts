import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { createAnonymousAccount } from "@/server/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/auth/anonymous { client } → { token, userId }: a new account without registration (extension's first run). */
export const POST = handle(async (req: Request) => {
  const b = await parseBody(req, z.object({ client: z.enum(["web", "extension"]).default("extension") }));
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
  return json(await createAnonymousAccount(b.client, ip), { status: 201, req });
});
