import { z } from "zod";
import { handle, json, parseBody } from "@/server/api/http";
import { startTracking } from "@/server/test-lab";

export const runtime = "nodejs";

const Body = z.object({
  missionId: z.string().min(1),
  alertDropPercent: z.number().int().min(1).max(50),
  alternatives: z.boolean(),
  stores: z.array(z.string()).nullish(),
});

/** POST /api/test/start — "Start tracking" with the chosen settings. */
export const POST = handle(async (req: Request) => {
  const { missionId, ...cfg } = await parseBody(req, Body);
  return json(await startTracking(missionId, cfg), { req });
});
