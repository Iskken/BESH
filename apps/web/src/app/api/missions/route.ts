import { handle, json, preflight } from "@/server/api/http";
import { listMissions } from "@/server/views";
import { ensureSeeded } from "@/server/seed";
import { apiUser } from "@/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

export const GET = handle(async (req: Request) => {
  await ensureSeeded();
  const state = new URL(req.url).searchParams.get("state") ?? undefined;
  // Only the caller's own items (the extension checks "is this page saved?" against this list).
  return json(await listMissions(state, await apiUser()), { req });
});
