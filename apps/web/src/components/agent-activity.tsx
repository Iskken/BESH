"use client";

import { useEffect, useRef, useState } from "react";

type Row = { id: string; updatedAt?: string; createdAt?: string };
type State = {
  user: { id: string; name: string; telegramLinked: boolean } | null;
  chat: { id: string; role: "user" | "agent"; text: string; channel: string; createdAt: string }[];
  memory: { id: string; kind: string; content: string; remindAt: string | null; status: string; source: string; updatedAt: string }[];
  preferences: { id: string; key: string; value: string; direction: string; strength: number; evidence: { at: string; source: string; note: string }[]; updatedAt: string }[];
  wishlist: { id: string; title: string; comment: string | null; source: string; state: string; bucket: string | null; reason: string | null; deadline: string | null; setBy: string | null; createdAt: string; updatedAt: string }[];
  notifications: { id: string; channel: string; title: string; body: string; state: string; createdAt: string }[];
  at: string;
};

const POLL_MS = 2000;
const FLASH_MS = 8000;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });
const BUCKET_TONE: Record<string, string> = { priority: "var(--red)", upcoming: "var(--cobalt)", deals: "var(--moss)", later: "var(--saffron)", unsorted: "var(--ink-3)" };

/** Remembers each row's version; returns "new" / "changed" for rows that differ from the last poll, kept for FLASH_MS. */
function useChanges() {
  const seen = useRef(new Map<string, string>());
  const flashes = useRef(new Map<string, { kind: "new" | "changed"; until: number }>());
  const first = useRef(true);
  return (table: string, rows: Row[]) => {
    const now = Date.now();
    for (const r of rows) {
      const key = `${table}:${r.id}`;
      const ver = JSON.stringify(r);
      const prev = seen.current.get(key);
      if (!first.current && prev !== ver) flashes.current.set(key, { kind: prev ? "changed" : "new", until: now + FLASH_MS });
      seen.current.set(key, ver);
    }
    return (id: string) => {
      const f = flashes.current.get(`${table}:${id}`);
      return f && f.until > Date.now() ? f.kind : null;
    };
  };
}

export function AgentActivity() {
  const [s, setS] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const track = useChanges();
  const [, force] = useState(0);
  const flags = useRef<Record<string, (id: string) => "new" | "changed" | null>>({});
  const firstDone = useRef(false);
  const chatBox = useRef<HTMLOListElement>(null);
  const lastChatId = useRef<string | null>(null);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (!live) return;
      try {
        const res = await fetch("/api/agent-state", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d: State = await res.json();
        if (stop) return;
        flags.current = {
          chat: track("chat", d.chat),
          memory: track("memory", d.memory),
          preferences: track("preferences", d.preferences),
          wishlist: track("wishlist", d.wishlist),
          notifications: track("notifications", d.notifications),
        };
        if (!firstDone.current) firstDone.current = true;
        setS(d);
        setError(null);
      } catch (e) {
        setError(`Couldn't refresh (${(e as Error).message}). Retrying…`);
      }
    };
    tick();
    const t = setInterval(tick, POLL_MS);
    const f = setInterval(() => force((n) => n + 1), 1000); // let highlights fade
    return () => {
      stop = true;
      clearInterval(t);
      clearInterval(f);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const flag = (table: string, id: string) => flags.current[table]?.(id) ?? null;
  const hl = (table: string, id: string): React.CSSProperties => {
    const f = flag(table, id);
    return f ? { background: f === "new" ? "color-mix(in srgb, var(--moss) 16%, transparent)" : "color-mix(in srgb, var(--saffron) 20%, transparent)", transition: "background 1s" } : { transition: "background 1s" };
  };
  const Badge = ({ table, id }: { table: string; id: string }) => {
    const f = flag(table, id);
    return f ? (
      <span className="ml-1.5 rounded-full px-1.5 py-px text-[10.5px] font-bold uppercase tracking-wide" style={{ color: f === "new" ? "var(--moss)" : "var(--rust)", border: "1px solid currentColor" }}>
        {f}
      </span>
    ) : null;
  };

  // Keep the conversation scrolled to the newest message.
  useEffect(() => {
    const last = s?.chat[s.chat.length - 1]?.id ?? null;
    if (last && last !== lastChatId.current && chatBox.current) chatBox.current.scrollTop = chatBox.current.scrollHeight;
    lastChatId.current = last;
  }, [s]);

  if (!s) return <p className="muted">{error ?? "Loading the agent's data…"}</p>;
  const activeMem = s.memory.filter((m) => m.status === "active");
  const pastMem = s.memory.filter((m) => m.status !== "active");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">Agent activity · {s.user?.name ?? "?"}</h1>
          <p className="max-w-[64ch] text-[15px] secondary">
            Live view of what the agent stores for this user. Send a Telegram message and watch which rows appear (green, NEW) or change (amber, CHANGED).
            {s.user && !s.user.telegramLinked && " This user isn't linked to a Telegram chat yet: send /iam " + s.user.name + " to the bot."}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[13px]">
          <span className="flex items-center gap-1.5 secondary">
            <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: live ? "var(--moss)" : "var(--ink-3)" }} />
            {live ? `Live · updated ${time(s.at)}` : "Paused"}
          </span>
          <button className="btn btn-sm" onClick={() => setLive((v) => !v)}>
            {live ? "Pause" : "Resume"}
          </button>
        </div>
      </div>
      {error && <p className="text-[13px] text-[var(--rust)]">{error}</p>}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Chat */}
        <section className="panel flex min-w-0 flex-col gap-2 p-4">
          <h2 className="text-[15px] font-bold">
            Conversation <span className="font-normal muted">chat_messages · {s.chat.length}</span>
          </h2>
          {s.chat.length === 0 && <p className="text-[13px] muted">No messages yet. Write to @lurkagentbot.</p>}
          <ol ref={chatBox} className="flex max-h-[70vh] flex-col gap-2 overflow-auto pr-1">
            {s.chat.map((c) => (
              <li key={c.id} className={`flex ${c.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className="max-w-[88%] rounded-[12px] px-3 py-2 text-[13.5px] leading-snug"
                  style={{
                    ...hl("chat", c.id),
                    background: c.role === "user" ? "color-mix(in srgb, var(--cobalt) 14%, transparent)" : "var(--sunken)",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {c.text}
                  <div className="mt-1 text-[11px] muted">
                    {c.role === "user" ? "you" : "agent"} · {time(c.createdAt)}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="flex min-w-0 flex-col gap-5">
          {/* Memory */}
          <section className="panel flex flex-col gap-2 p-4">
            <h2 className="text-[15px] font-bold">
              Memory <span className="font-normal muted">user_memory · {activeMem.length} active</span>
            </h2>
            {s.memory.length === 0 && <p className="text-[13px] muted">Nothing remembered yet. Vague messages are not stored.</p>}
            <ul className="flex flex-col">
              {[...activeMem, ...pastMem].map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t border-[var(--line)] px-1 py-1.5 text-[13.5px] first:border-0" style={{ ...hl("memory", m.id), opacity: m.status === "active" ? 1 : 0.55 }}>
                  <span className="tag">{m.kind}</span>
                  <span className={m.status !== "active" ? "line-through" : ""}>{m.content}</span>
                  {m.remindAt && <span className="text-[12px] muted">⏰ {when(m.remindAt)}</span>}
                  <span className="text-[12px] muted">{m.status !== "active" ? m.status : m.source}</span>
                  <Badge table="memory" id={m.id} />
                </li>
              ))}
            </ul>
          </section>

          {/* Preferences */}
          <section className="panel flex flex-col gap-2 p-4">
            <h2 className="text-[15px] font-bold">
              Preferences <span className="font-normal muted">user_preferences · {s.preferences.length}</span>
            </h2>
            {s.preferences.length === 0 && <p className="text-[13px] muted">No preferences learned yet.</p>}
            <ul className="flex flex-col">
              {s.preferences.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--line)] px-1 py-1.5 text-[13.5px] first:border-0" style={hl("preferences", p.id)}>
                  <span className="font-semibold" style={{ color: p.direction === "likes" ? "var(--moss)" : "var(--red)" }}>
                    {p.direction}
                  </span>
                  <span>
                    {p.key}: <b>{p.value}</b>
                  </span>
                  <span className="flex items-center gap-1.5 text-[12px] muted">
                    <span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-[var(--sunken)]">
                      <span className="block h-full" style={{ width: `${Math.round(p.strength * 100)}%`, background: p.direction === "likes" ? "var(--moss)" : "var(--red)" }} />
                    </span>
                    {Math.round(p.strength * 100)}%
                  </span>
                  <span className="min-w-0 text-[12px] italic muted">“{p.evidence[p.evidence.length - 1]?.note}”</span>
                  <Badge table="preferences" id={p.id} />
                </li>
              ))}
            </ul>
          </section>

          {/* Wishlist + priorities */}
          <section className="panel flex flex-col gap-2 p-4">
            <h2 className="text-[15px] font-bold">
              Wishlist and priorities <span className="font-normal muted">missions + item_priorities · {s.wishlist.length}</span>
            </h2>
            <ul className="flex flex-col">
              {s.wishlist.map((w) => (
                <li key={w.id} className="flex flex-col gap-0.5 border-t border-[var(--line)] px-1 py-1.5 text-[13.5px] first:border-0" style={hl("wishlist", w.id)}>
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: BUCKET_TONE[w.bucket ?? "unsorted"] }} />
                    <span className="font-semibold">{w.bucket ?? "not sorted"}</span>
                    <span className="min-w-0" style={{ overflowWrap: "anywhere" }}>
                      {w.title}
                    </span>
                    {w.source === "chat" && <span className="tag">added in chat</span>}
                    {w.deadline && <span className="text-[12px] text-[var(--red)]">by {w.deadline}</span>}
                    <Badge table="wishlist" id={w.id} />
                  </div>
                  {w.reason && (
                    <div className="pl-4 text-[12.5px] secondary">
                      {w.setBy === "user" ? "You" : "Agent"}: {w.reason}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {/* Notifications */}
          <section className="panel flex flex-col gap-2 p-4">
            <h2 className="text-[15px] font-bold">
              Notifications <span className="font-normal muted">notifications · last {s.notifications.length}</span>
            </h2>
            {s.notifications.length === 0 && <p className="text-[13px] muted">None yet.</p>}
            <ul className="flex flex-col">
              {s.notifications.map((n) => (
                <li key={n.id} className="flex flex-col gap-0.5 border-t border-[var(--line)] px-1 py-1.5 text-[13px] first:border-0" style={hl("notifications", n.id)}>
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="tag">{n.channel === "telegram" ? "telegram" : "in app"}</span>
                    <span className="font-semibold">{n.title}</span>
                    <span className="text-[12px] muted">
                      {time(n.createdAt)} · {n.state}
                    </span>
                    <Badge table="notifications" id={n.id} />
                  </div>
                  <div className="secondary">{n.body}</div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
