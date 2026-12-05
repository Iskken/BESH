import { eq } from "drizzle-orm";
import { handle, json, preflight } from "@/server/api/http";
import { requireUser } from "@/server/user";
import { getDb, schema } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = async (req: Request) => preflight(req);

/** GET /api/auth/me — who this session belongs to (401 if not signed in). */
export const GET = handle(async (req: Request) => {
  const userId = await requireUser();
  const [u] = await (await getDb()).select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  return json({ userId, name: u?.name ?? "", telegramUsername: u?.telegramUsername ? `@${u.telegramUsername}` : null }, { req });
});
