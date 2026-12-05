import { handle, json } from "@/server/api/http";
import { checkStores } from "@/server/live/stores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/test/stores — read every supported store's sample page now, from wherever this runs. */
export const GET = handle(async (req: Request) =>
  json({ ranOn: process.env.VERCEL ? `Vercel (${process.env.VERCEL_REGION ?? "?"})` : "this computer", checkedAt: new Date().toISOString(), stores: await checkStores() }, { req }),
);
