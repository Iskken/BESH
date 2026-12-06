import Link from "next/link";
import { desc } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import type { AgentProfile } from "@/server/agent/profile";

export const dynamic = "force-dynamic";

/** Admin (password-protected, see src/proxy.ts): every user, with a link to what the agent knows about them. */
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }) : "—";

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const showArchived = (await searchParams).archived === "1";
  const db = await getDb();
  const [users, missions, chat, profiles] = await Promise.all([
    db.select().from(schema.users).orderBy(desc(schema.users.createdAt)),
    db.select().from(schema.missions),
    db.select({ userId: schema.chatMessages.userId, createdAt: schema.chatMessages.createdAt }).from(schema.chatMessages),
    db.select().from(schema.settings),
  ]);
  const profileOf = new Map<string, AgentProfile>();
  for (const s of profiles)
    if (s.key.startsWith("agent_profile:"))
      try {
        profileOf.set(s.key.slice("agent_profile:".length), JSON.parse(s.value) as AgentProfile);
      } catch {
        // unreadable: shown as not built
      }
  const shown = users.filter((u) => showArchived || !u.archivedAt);
  const archived = users.length - users.filter((u) => !u.archivedAt).length;
  const lastActive = (id: string) =>
    [...missions.filter((m) => m.userId === id).map((m) => m.updatedAt), ...chat.filter((c) => c.userId === id).map((c) => c.createdAt)].sort().at(-1) ?? null;

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em]">Users</h1>
          <p className="mt-1 secondary">
            {users.length - archived} active users, newest first. Open one to see what the agent has learned about them.
          </p>
        </div>
        <div className="flex gap-4 text-[14px]">
          <Link href={showArchived ? "/admin/users" : "/admin/users?archived=1"} className="link">
            {showArchived ? "Hide archived" : `Show ${archived} archived`}
          </Link>
          <Link href="/admin" className="link">
            Admin
          </Link>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[14px]">
          <thead className="border-b border-[var(--line)] text-left label">
            <tr>
              <th className="py-2 pr-4">User</th>
              <th className="py-2 pr-4">Joined</th>
              <th className="py-2 pr-4">Telegram</th>
              <th className="py-2 pr-4 text-right">Wishlist</th>
              <th className="py-2 pr-4 text-right">Bought</th>
              <th className="py-2 pr-4 text-right">Chat</th>
              <th className="py-2 pr-4">Agent's profile</th>
              <th className="py-2 pr-4">Last active</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const ms = missions.filter((m) => m.userId === u.id);
              const p = profileOf.get(u.id);
              return (
                <tr key={u.id} className="border-b border-[var(--line)] align-top">
                  <td className="py-2 pr-4">
                    <Link href={`/admin/users/${u.id}`} className="font-semibold link">
                      {u.name}
                    </Link>
                    <div className="text-[12px] muted">{u.id}</div>
                    {u.archivedAt ? <span className="tag">archived</span> : null}
                  </td>
                  <td className="py-2 pr-4 muted">{when(u.createdAt)}</td>
                  <td className="py-2 pr-4">{u.telegramUsername ? `@${u.telegramUsername}` : u.telegramChatId ? "linked" : "—"}</td>
                  <td className="num py-2 pr-4 text-right">{ms.filter((m) => m.state !== "done").length}</td>
                  <td className="num py-2 pr-4 text-right">{ms.filter((m) => m.resolution === "bought").length}</td>
                  <td className="num py-2 pr-4 text-right">{chat.filter((c) => c.userId === u.id).length}</td>
                  <td className="max-w-[360px] py-2 pr-4">
                    {p ? (
                      <>
                        <div className="line-clamp-2">{p.summary || "(no summary)"}</div>
                        <div className="text-[12px] muted">
                          {p.traits.length} insights · price {p.priceSensitivity.level} · {when(p.builtAt)}
                        </div>
                      </>
                    ) : (
                      <span className="muted">not built yet</span>
                    )}
                  </td>
                  <td className="py-2 pr-4 muted">{when(lastActive(u.id))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
