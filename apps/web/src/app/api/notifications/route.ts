import { handle, json, preflight } from "@/server/api/http";
import { listNotifications } from "@/server/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

export const GET = handle(async (req: Request) => json({ notifications: await listNotifications() }, { req }));
