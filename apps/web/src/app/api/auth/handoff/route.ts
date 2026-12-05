import { handle, json, preflight } from "@/server/api/http";
import { createHandoff } from "@/server/accounts";
import { requireUser } from "@/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** The website people open from the extension (first of LURK_WEB_ORIGINS, else local dev). */
const website = () => (process.env.LURK_WEB_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).find(Boolean) || "http://localhost:8080";

/** POST /api/auth/handoff → { url }: open the website signed in to this account (one-time code, 2 minutes). */
export const POST = handle(async (req: Request) => {
  const code = await createHandoff(await requireUser());
  return json({ url: `${website()}/connect?code=${encodeURIComponent(code)}` }, { req });
});
