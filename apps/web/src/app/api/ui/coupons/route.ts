import { z } from "zod";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { lookupCouponsBatch } from "@/server/live/coupons";
import { requireUser } from "@/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

const Body = z.object({
  items: z
    .array(
      z.object({
        url: z.string().nullish(),
        store: z.string().nullish(),
        title: z.string().nullish(),
        price: z.number().nullish(),
      }),
    )
    .max(20),
});

/** POST /api/ui/coupons — look up coupon codes and loyalty programs for a batch of store items. */
export const POST = handle(async (req: Request) => {
  await requireUser();
  const body = await parseBody(req, Body);
  const byStore = await lookupCouponsBatch(body.items);
  return json({ byStore }, { req });
});
