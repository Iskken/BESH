import { handle, json, preflight } from "@/server/api/http";
import { seedDatabase } from "@/server/seed";

export const runtime = "nodejs";
export const OPTIONS = async (req: Request) => preflight(req);

/** Demo reset: wipes missions, insights, notifications and re-seeds offers. */
export const POST = handle(async (req: Request) => json(await seedDatabase(), { req }));
