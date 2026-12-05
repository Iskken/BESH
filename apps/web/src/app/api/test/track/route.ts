import { after } from "next/server";
import { z } from "zod";
import { handle, json, parseBody } from "@/server/api/http";
import { trackFromUrl } from "@/server/test-lab";
import { runMission } from "@/server/pipeline/mission";

export const runtime = "nodejs";
/** The live search runs after the response (SerpApi + store pages, ~30 s). */
export const maxDuration = 120;

const Body = z.object({
  url: z.string().url(),
  comment: z.string().max(1000).nullish(),
  name: z.string().max(200).nullish(),
  price: z.number().int().positive().nullish(),
});

/** POST /api/test/track — test page: read a store URL server-side, save it, start the live search. */
export const POST = handle(async (req: Request) => {
  const { url, comment, name, price } = await parseBody(req, Body);
  const r = await trackFromUrl(url, comment ?? null, { name, price });
  if (r.created) after(() => runMission(r.missionId, r.revision));
  return json(r, { status: r.created ? 201 : 200, req });
});
