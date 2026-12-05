import { handle, json, preflight } from "@/server/api/http";
import { currentUserId } from "@/server/user";
import { uiState } from "@/server/ui/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** GET /api/ui/state — wishlist + profile in the gallery UI's shape, for the current user. */
export const GET = handle(async (req: Request) => json(await uiState(await currentUserId()), { req }));
