import { onItemSaved } from "@/server/agent/instant";
import { after } from "next/server";
import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { requireUser } from "@/server/user";
import { addUiItem } from "@/server/ui/feed";
import { loadContext } from "@/server/agent/context";
import { prioritize } from "@/server/agent/priority";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

const Body = z.object({
  name: z.string().min(1).max(200),
  url: z.string().url().max(2000).nullish(),
  brand: z.string().max(100).nullish(),
  price: z.number().int().nonnegative().nullish(),
  note: z.string().max(1000).nullish(),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});

/** POST /api/ui/items — the user adds an item from the UI; the agent sorts it right after. */
export const POST = handle(async (req: Request) => {
  const b = await parseBody(req, Body);
  const userId = await requireUser();
  const id = await addUiItem(userId, b);
  after(async () => {
    await prioritize(await loadContext(userId));
    await onItemSaved(userId, id);
  });
  return json({ id }, { status: 201, req });
});
