import Link from "next/link";
import { desc } from "drizzle-orm";
import { format, huf } from "@lurk/shared";
import { getDb, schema } from "@/server/db";
import { DemoNudges } from "@/components/admin-controls";

export const dynamic = "force-dynamic";

/**
 * Hidden admin view (localhost:3000/admin/data, not linked anywhere): every user and everything stored
 * for them. Read-only, except the demo buttons that send a proactive message. No auth in this build, so don't expose this page publicly.
 */
const ft = (n: number | null) => (n == null ? "unknown" : format(huf(n)));
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }) : "";
const SECTION: Record<string, string> = { priority: "Priority", upcoming: "Upcoming", deals: "Good deals", later: "For later", unsorted: "Unsorted" };

export default async function AdminDataPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const showArchived = (await searchParams).archived === "1";
  const db = await getDb();
  const [users, missions, captures, prios, memory, prefs, chat, notes] = await Promise.all([
    db.select().from(schema.users).orderBy(schema.users.createdAt),
    db.select().from(schema.missions),
    db.select().from(schema.captures),
    db.select().from(schema.itemPriorities),
    db.select().from(schema.userMemory).orderBy(desc(schema.userMemory.updatedAt)),
    db.select().from(schema.userPreferences).orderBy(desc(schema.userPreferences.strength)),
    db.select().from(schema.chatMessages).orderBy(desc(schema.chatMessages.createdAt)),
    db.select().from(schema.notifications).orderBy(desc(schema.notifications.createdAt)),
  ]);
  const shown = users.filter((u) => showArchived || !u.archivedAt);
  const archivedCount = users.filter((u) => u.archivedAt).length;

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em]">All users and data</h1>
          <p className="mt-1 max-w-[70ch] secondary">
            Read-only admin view of the database ({users.length - archivedCount} active users). Refresh the page for the latest. Not linked from the app and not protected, so
            keep it on localhost.
          </p>
        </div>
        <Link href={showArchived ? "/admin/data" : "/admin/data?archived=1"} className="link text-[14px]">
          {showArchived ? "Hide archived users" : `Show ${archivedCount} archived users`}
        </Link>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[14px]">
          <thead className="border-b border-[var(--line)] text-left label">
            <tr>
              <th className="py-2 pr-4">User</th>
              <th className="py-2 pr-4">Telegram</th>
              <th className="py-2 pr-4 text-right">Items</th>
              <th className="py-2 pr-4 text-right">Memory</th>
              <th className="py-2 pr-4 text-right">Prefs</th>
              <th className="py-2 pr-4 text-right">Chat</th>
              <th className="py-2 pr-4">Last message</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const c = chat.filter((m) => m.userId === u.id);
              return (
                <tr key={u.id} className="border-b border-[var(--line)]">
                  <td className="py-2 pr-4">
                    <a href={`#${u.id}`} className="font-semibold link">
                      {u.name}
                    </a>
                    <span className="ml-2 text-[12px] muted">{u.id}</span>
                    {u.archivedAt ? <span className="ml-2 tag">archived</span> : null}
                  </td>
                  <td className="py-2 pr-4">{u.telegramChatId ? `linked (${u.telegramChatId})` : "—"}</td>
                  <td className="num py-2 pr-4 text-right">{missions.filter((m) => m.userId === u.id && m.state !== "done").length}</td>
                  <td className="num py-2 pr-4 text-right">{memory.filter((m) => m.userId === u.id && m.status === "active").length}</td>
                  <td className="num py-2 pr-4 text-right">{prefs.filter((p) => p.userId === u.id).length}</td>
                  <td className="num py-2 pr-4 text-right">{c.length}</td>
                  <td className="py-2 pr-4 muted">{when(c[0]?.createdAt ?? null)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {shown.map((u) => {
        const items = missions
          .filter((m) => m.userId === u.id)
          .map((m) => ({ m, c: captures.find((c) => c.id === m.captureId), p: prios.find((p) => p.missionId === m.id) }))
          .sort((a, b) => (b.c?.createdAt ?? "").localeCompare(a.c?.createdAt ?? ""));
        const mem = memory.filter((m) => m.userId === u.id);
        const pr = prefs.filter((p) => p.userId === u.id);
        const ch = chat.filter((m) => m.userId === u.id).slice(0, 40).reverse();
        const nt = notes.filter((n) => n.userId === u.id && n.channel === "in_app").slice(0, 15);
        return (
          <details key={u.id} id={u.id} className="panel p-4" open={!u.archivedAt}>
            <summary className="cursor-pointer text-[18px] font-bold">
              {u.name} <span className="text-[13px] font-normal muted">· {u.id} · joined {when(u.createdAt)}</span>
            </summary>

            <div className="mt-4 grid gap-6">
              <section>
                <h3 className="mb-2 text-[15px] font-semibold">Demo: send a proactive message now</h3>
                <DemoNudges userId={u.id} />
              </section>
              <section>
                <h3 className="mb-2 text-[15px] font-semibold">Wishlist ({items.length})</h3>
                {items.length === 0 ? (
                  <p className="text-[13px] muted">Nothing saved.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead className="border-b border-[var(--line)] text-left label">
                        <tr>
                          <th className="py-1.5 pr-3">Product</th>
                          <th className="py-1.5 pr-3">Section</th>
                          <th className="py-1.5 pr-3">Why (comment)</th>
                          <th className="py-1.5 pr-3">Agent's reason</th>
                          <th className="py-1.5 pr-3 text-right">Price</th>
                          <th className="py-1.5 pr-3">State</th>
                          <th className="py-1.5 pr-3">Saved</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(({ m, c, p }) => (
                          <tr key={m.id} className="border-b border-[var(--line)] align-top">
                            <td className="max-w-[280px] py-1.5 pr-3">
                              {c?.url && !c.url.startsWith("lurk://") ? (
                                <a href={c.url} target="_blank" rel="noopener noreferrer" className="link">
                                  {c?.title}
                                </a>
                              ) : (
                                c?.title
                              )}
                            </td>
                            <td className="py-1.5 pr-3 whitespace-nowrap">
                              {p ? SECTION[p.bucket] ?? p.bucket : "—"}
                              {p?.setBy === "user" ? <span className="ml-1 muted">(by user)</span> : null}
                              {p?.deadline ? <div className="text-[12px] text-[var(--red)]">by {p.deadline}</div> : null}
                            </td>
                            <td className="max-w-[220px] py-1.5 pr-3 italic secondary">{c?.rawComment ?? "—"}</td>
                            <td className="max-w-[260px] py-1.5 pr-3 secondary">{p?.reason ?? "—"}</td>
                            <td className="num py-1.5 pr-3 text-right whitespace-nowrap">{ft(c?.price ?? null)}</td>
                            <td className="py-1.5 pr-3">{m.state}</td>
                            <td className="py-1.5 pr-3 whitespace-nowrap muted">{when(c?.createdAt ?? null)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <div className="grid gap-6 md:grid-cols-2">
                <section>
                  <h3 className="mb-2 text-[15px] font-semibold">Memory ({mem.length})</h3>
                  {mem.length === 0 ? <p className="text-[13px] muted">Nothing remembered.</p> : null}
                  <ul className="space-y-1 text-[13px]">
                    {mem.map((m) => (
                      <li key={m.id} className={m.status !== "active" ? "muted line-through" : ""}>
                        <span className="tag mr-1.5">{m.kind}</span>
                        {m.content}
                        {m.remindAt ? <span className="ml-1.5 muted">⏰ {when(m.remindAt)}</span> : null}
                        <span className="ml-1.5 muted">· {m.status !== "active" ? m.status : m.source}</span>
                      </li>
                    ))}
                  </ul>
                </section>
                <section>
                  <h3 className="mb-2 text-[15px] font-semibold">Preferences ({pr.length})</h3>
                  {pr.length === 0 ? <p className="text-[13px] muted">None learned.</p> : null}
                  <ul className="space-y-1 text-[13px]">
                    {pr.map((p) => (
                      <li key={p.id}>
                        <b style={{ color: p.direction === "likes" ? "var(--moss)" : "var(--red)" }}>{p.direction}</b> {p.key}: {p.value}{" "}
                        <span className="muted">
                          ({Math.round(p.strength * 100)}%) “{p.evidence[p.evidence.length - 1]?.note}”
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <section>
                  <h3 className="mb-2 text-[15px] font-semibold">Chat (last {ch.length})</h3>
                  {ch.length === 0 ? <p className="text-[13px] muted">No messages.</p> : null}
                  <ol className="max-h-[420px] space-y-1.5 overflow-auto pr-1 text-[13px]">
                    {ch.map((m) => (
                      <li key={m.id} className={m.role === "user" ? "text-right" : ""}>
                        <span
                          className="inline-block max-w-[90%] whitespace-pre-wrap rounded-[10px] px-2.5 py-1.5 text-left"
                          style={{ background: m.role === "user" ? "color-mix(in srgb, var(--cobalt) 14%, transparent)" : "var(--sunken)" }}
                        >
                          {m.text}
                        </span>
                        <div className="text-[11px] muted">
                          {m.role} · {m.channel} · {when(m.createdAt)}
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
                <section>
                  <h3 className="mb-2 text-[15px] font-semibold">Notifications (last {nt.length})</h3>
                  {nt.length === 0 ? <p className="text-[13px] muted">None.</p> : null}
                  <ul className="space-y-2 text-[13px]">
                    {nt.map((n) => (
                      <li key={n.id}>
                        <div className="font-semibold">{n.title}</div>
                        <div className="secondary">{n.body}</div>
                        <div className="text-[11px] muted">{when(n.createdAt)}</div>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          </details>
        );
      })}
    </main>
  );
}
