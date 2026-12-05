import { after } from "next/server";
import { SimulatePriceInput } from "@lurk/shared";
import { handle, json, parseBody, preflight } from "@/server/api/http";
import { rerunAfterPriceChange, simulatePrice } from "@/server/admin";

export const runtime = "nodejs";
export const OPTIONS = async (req: Request) => preflight(req);

export const POST = handle(async (req: Request) => {
  const { offerId, newPrice } = await parseBody(req, SimulatePriceInput);
  const r = await simulatePrice(offerId, newPrice);
  after(() => rerunAfterPriceChange(r.affected));
  return json({ observation: r.observation, affectedMissions: r.affected.map((a) => a.missionId) }, { req });
});
