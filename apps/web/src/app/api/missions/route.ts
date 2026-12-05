import { handle, json, preflight } from "@/server/api/http";
import { listMissions } from "@/server/views";
import { ensureSeeded } from "@/server/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

export const GET = handle(async (req: Request) => {
  await ensureSeeded();
  const state = new URL(req.url).searchParams.get("state") ?? undefined;
  return json(await listMissions(state), { req });
});
