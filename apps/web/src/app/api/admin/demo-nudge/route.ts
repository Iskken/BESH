import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { demoNudge } from "@/server/agent/proactive";
import { NUDGE_KINDS } from "@/server/agent/nudges";

export const runtime = "nodejs";
export const OPTIONS = async (req: Request) => preflight(req);

const Input = z.object({ userId: z.string().min(1), kind: z.enum(["auto", ...NUDGE_KINDS]) });

/** POST /api/admin/demo-nudge — fire one proactive trigger for a user now (hidden admin page, demo only). */
export const POST = handle(async (req: Request) => {
  const { userId, kind } = await parseBody(req, Input);
  const r = await demoNudge(userId, kind as Parameters<typeof demoNudge>[1]);
  return json(r, { req });
});
