import { handle, json, preflight } from "@/server/api/http";
import { currentUserId } from "@/server/user";
import { clearConversation } from "@/server/agent/clear";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** POST /api/ui/chat/clear — clear the conversation on the website and in Telegram. */
export const POST = handle(async (req: Request) => json(await clearConversation(await currentUserId()), { req }));
