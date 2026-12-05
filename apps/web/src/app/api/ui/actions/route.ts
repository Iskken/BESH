import { z } from "zod";
import { handle, json, parseBody, preflight, HttpError } from "@/server/api/http";
import { currentUserId } from "@/server/user";
import { applyUiAction, uiState } from "@/server/ui/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("remove"), id: z.string() }),
  z.object({ action: z.literal("restore"), id: z.string() }),
  z.object({ action: z.literal("priority"), id: z.string(), on: z.boolean() }),
  z.object({ action: z.literal("later"), id: z.string(), on: z.boolean() }),
  z.object({ action: z.literal("bucket"), id: z.string(), bucket: z.enum(["priority", "deals", "later", "upcoming", "unsorted"]) }),
  z.object({ action: z.literal("note"), id: z.string(), note: z.string().max(1000) }),
  z.object({ action: z.literal("deadline"), id: z.string(), deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
  z.object({ action: z.literal("meta"), id: z.string(), targetPrice: z.number().int().nonnegative().nullish(), occasion: z.string().max(100).nullish() }),
  z.object({ action: z.literal("order"), ids: z.array(z.string()).max(500) }),
  z.object({
    action: z.literal("profile"),
    patch: z.object({
      name: z.string().max(60).optional(),
      email: z.string().max(200).optional(),
      monthlyBudget: z.number().int().nonnegative().nullable().optional(),
      preferences: z.array(z.string().max(60)).max(30).optional(),
      retailers: z.array(z.string().max(60)).max(30).optional(),
      notifications: z.object({ deals: z.boolean(), deadlines: z.boolean(), weekly: z.boolean() }).optional(),
      telegramChatId: z.string().max(64).nullable().optional(),
      telegramUsername: z.string().max(64).nullable().optional(),
    }),
  }),
]);

/** POST /api/ui/actions — the user's own edits from the UI (never the agent). Returns the fresh state. */
export const POST = handle(async (req: Request) => {
  const a = await parseBody(req, Action);
  const userId = await currentUserId();
  try {
    await applyUiAction(userId, a);
  } catch (e) {
    if ((e as { status?: number }).status === 404) throw new HttpError(404, "not_found", "Item not found");
    throw e;
  }
  return json(await uiState(userId), { req });
});
