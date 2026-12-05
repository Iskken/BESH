import { cookies } from "next/headers";
import { listUsers, USER_COOKIE } from "@/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/user { userId } — switch the web app to another user (no auth: demo only). */
export async function POST(req: Request) {
  const { userId } = (await req.json().catch(() => ({}))) as { userId?: string };
  const users = await listUsers();
  if (!userId || !users.some((u) => u.id === userId)) return Response.json({ error: "unknown user" }, { status: 400 });
  (await cookies()).set(USER_COOKIE, userId, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  return Response.json({ ok: true, userId });
}
