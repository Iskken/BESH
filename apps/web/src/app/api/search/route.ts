import { handle, json, parseBody } from "@/server/api/http";
import { searchProducts } from "@/server/search/engine";
import { SearchSpec } from "@/server/search/spec";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST /api/search — run the product search for a SearchSpec (the same engine the agent's tool uses). */
export const POST = handle(async (req: Request) => json(await searchProducts(await parseBody(req, SearchSpec)), { req }));
