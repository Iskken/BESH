import Link from "next/link";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, desc, eq } from "drizzle-orm";
import { format, huf } from "@lurk/shared";
import { getDb, schema } from "@/server/db";
import { buildProfile, collectFacts, loadAgentProfile } from "@/server/agent/profile";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Admin (password-protected, see src/proxy.ts): one user, what the agent learned about them and why. */
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }) : "—";
const money = (n: number | null | undefined, currency?: string | null) =>
  n == null ? "—" : !currency || currency === "HUF" ? format(huf(n)) : `${n} ${currency}`;

async function rebuild(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  await buildProfile(id, { force: true });
  revalidatePath(`/admin/users/${id}`);
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
  if (!user) notFound();
  const [profile, facts, missions, captures, memory, chat, notes, settings, sessions] = await Promise.all([
    loadAgentProfile(id),
    collectFacts(id),
    db.select().from(schema.missions).where(eq(schema.missions.userId, id)),
    db.select().from(schema.captures).where(eq(schema.captures.userId, id)),
    db.select().from(schema.userMemory).where(and(eq(schema.userMemory.userId, id), eq(schema.userMemory.status, "active"))),
    db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, id)).orderBy(desc(schema.chatMessages.createdAt)).limit(30),
    db.select().from(schema.notifications).where(eq(schema.notifications.userId, id)).orderBy(desc(schema.notifications.createdAt)).limit(15),
    db.select().from(schema.settings),
    db.select({ userId: schema.sessions.userId }).from(schema.sessions).where(eq(schema.sessions.userId, id)),
  ]);
  const setting = <T,>(key: string, fallback: T): T => {
    const row = settings.find((s) => s.key === key);
    try {
      return row ? (JSON.parse(row.value) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const rejected = setting<string[]>(`agent_profile_rejected:${id}`, []);
  const savings = setting<{ goals?: { name: string; cost: number | null; currency: string }[] }>(`ui_savings:${id}`, {});
  const factText = new Map(facts.map((f) => [f.id, f.fact]));
  const describe = (fid: string) => {
    const f = factText.get(fid) as Record<string, unknown> | string | undefined;
    if (f == null) return fid;
    if (typeof f === "string") return f;
    return String(f.title ?? f.text ?? f.name ?? f.content ?? f.item ?? JSON.stringify(f)).slice(0, 90);
  };
  const capOf = (m: (typeof missions)[number]) => captures.find((c) => c.id === m.captureId);
  const sorted = [...missions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/users" className="link text-[14px]">
            ← All users
          </Link>
          <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-[-0.02em]">{user.name}</h1>
          <p className="mt-1 secondary">
            {user.id} · joined {when(user.createdAt)} · {user.telegramUsername ? `Telegram @${user.telegramUsername}` : user.telegramChatId ? "Telegram linked" : "no Telegram"} ·{" "}
            {sessions.length} session{sessions.length === 1 ? "" : "s"}
            {user.archivedAt ? " · archived" : ""}
          </p>
        </div>
      </div>

      <section className="panel space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[18px] font-bold">What the agent has learned</h2>
          <form action={rebuild} className="flex items-center gap-3">
            <input type="hidden" name="id" value={id} />
            <span className="text-[12px] muted">
              {profile ? `built ${when(profile.builtAt)} from ${profile.factCount} facts` : `not built yet · ${facts.length} facts available`}
            </span>
            <button type="submit" className="btn">
              Rebuild profile now
            </button>
          </form>
        </div>
        {profile ? (
          <>
            <p className="text-[15px]">{profile.summary || <span className="muted">(no summary)</span>}</p>
            <table className="w-full text-[13px]">
              <thead className="border-b border-[var(--line)] text-left label">
                <tr>
                  <th className="py-1.5 pr-3">Insight</th>
                  <th className="py-1.5 pr-3">Area</th>
                  <th className="py-1.5 pr-3">Confidence</th>
                  <th className="py-1.5 pr-3">Because of</th>
                </tr>
              </thead>
              <tbody>
                {profile.traits.map((t) => (
                  <tr key={t.statement} className="border-b border-[var(--line)] align-top">
                    <td className="py-1.5 pr-3">{t.statement}</td>
                    <td className="py-1.5 pr-3 muted">{t.area}</td>
                    <td className="py-1.5 pr-3">{t.confidence}</td>
                    <td className="py-1.5 pr-3 text-[12px] muted">
                      {t.evidence.map((e) => (
                        <div key={e}>
                          <span className="font-mono">{e.split(":")[0]}</span> {describe(e)}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-[max-content_1fr]">
              <dt className="label">Price sensitivity</dt>
              <dd>{profile.priceSensitivity.level}</dd>
              <dt className="label">Brands liked</dt>
              <dd>{profile.brands.likes.map((b) => b.name).join(", ") || "—"}</dd>
              <dt className="label">Brands avoided</dt>
              <dd>{profile.brands.avoids.map((b) => b.name).join(", ") || "—"}</dd>
              <dt className="label">Coming up</dt>
              <dd>{profile.upcoming.map((u) => `${u.what}${u.date ? ` (${u.date})` : ""}`).join(" · ") || "—"}</dd>
              <dt className="label">Would like to know</dt>
              <dd>{profile.openQuestion ?? "—"}</dd>
              <dt className="label">User said "Not true"</dt>
              <dd>{rejected.length ? rejected.join(" · ") : "—"}</dd>
            </dl>
          </>
        ) : (
          <p className="text-[13px] muted">The agent hasn't looked at this user yet (it does on the next tick after they do something).</p>
        )}
        <details>
          <summary className="cursor-pointer text-[13px] font-semibold">Facts the agent sees ({facts.length})</summary>
          <pre className="mt-2 max-h-[400px] overflow-auto whitespace-pre-wrap text-[12px]">
            {facts.map((f) => `${f.id}: ${JSON.stringify(f.fact)}`).join("\n")}
          </pre>
        </details>
      </section>

      <section className="panel p-4">
        <h2 className="mb-2 text-[18px] font-bold">Wishlist and purchases ({missions.length})</h2>
        <table className="w-full text-[13px]">
          <thead className="border-b border-[var(--line)] text-left label">
            <tr>
              <th className="py-1.5 pr-3">Product</th>
              <th className="py-1.5 pr-3">Their note</th>
              <th className="py-1.5 pr-3 text-right">Saved at</th>
              <th className="py-1.5 pr-3">State</th>
              <th className="py-1.5 pr-3">Saved</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((m) => {
              const c = capOf(m);
              return (
                <tr key={m.id} className="border-b border-[var(--line)] align-top">
                  <td className="py-1.5 pr-3">
                    {c ? (
                      <a href={c.url.startsWith("lurk://") ? undefined : c.url} target="_blank" rel="noreferrer" className="link">
                        {c.title}
                      </a>
                    ) : (
                      m.id
                    )}
                  </td>
                  <td className="py-1.5 pr-3 muted">{c?.rawComment ?? "—"}</td>
                  <td className="num py-1.5 pr-3 text-right">{money(c?.price, c?.currency)}</td>
                  <td className="py-1.5 pr-3">
                    {m.state === "done" ? (m.resolution === "bought" ? `bought for ${money(m.paidAmount, c?.currency)}` : (m.resolution ?? "done")) : m.state}
                  </td>
                  <td className="py-1.5 pr-3 muted">{when(m.createdAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="panel p-4">
          <h2 className="mb-2 text-[18px] font-bold">Goals and memory</h2>
          <ul className="space-y-1 text-[13px]">
            {(savings.goals ?? []).map((g) => (
              <li key={g.name}>
                Goal: {g.name} {g.cost != null ? `· ${money(g.cost, g.currency)}` : ""}
              </li>
            ))}
            {memory.map((m) => (
              <li key={m.id}>
                <span className="muted">{m.kind}:</span> {m.content}
                {m.remindAt ? <span className="muted"> · remind {when(m.remindAt)}</span> : null}
              </li>
            ))}
            {!(savings.goals ?? []).length && !memory.length ? <li className="muted">Nothing.</li> : null}
          </ul>
        </section>
        <section className="panel p-4">
          <h2 className="mb-2 text-[18px] font-bold">Agent messages</h2>
          <ul className="space-y-2 text-[13px]">
            {notes.map((n) => (
              <li key={n.id}>
                <span className="muted">{when(n.createdAt)} · {n.channel}</span>
                <div>{n.body}</div>
              </li>
            ))}
            {!notes.length ? <li className="muted">None yet.</li> : null}
          </ul>
        </section>
      </div>

      <section className="panel p-4">
        <h2 className="mb-2 text-[18px] font-bold">Recent chat</h2>
        <ul className="space-y-1.5 text-[13px]">
          {[...chat].reverse().map((c) => (
            <li key={c.id}>
              <span className={c.role === "user" ? "font-semibold" : "muted"}>{c.role === "user" ? user.name : "Lurk"}:</span> {c.text}
              <span className="ml-2 text-[11px] muted">{when(c.createdAt)}</span>
            </li>
          ))}
          {!chat.length ? <li className="muted">No conversation.</li> : null}
        </ul>
      </section>
    </main>
  );
}
