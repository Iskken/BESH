import { createFileRoute } from "@tanstack/react-router";
import { ArrowUp, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { AppShell } from "@/components/lurk/AppShell";
import { Logo } from "@/components/lurk/Logo";
import { MiniCard } from "@/components/lurk/MiniCard";
import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { askAgent, clearConversation, loadConversation, useStore, type ChatLine } from "@/lib/store";

export const Route = createFileRoute("/assistant")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => {
    const q = search["q"];
    return typeof q === "string" && q.trim() ? { q: q.slice(0, 300) } : {};
  },
  head: () => ({
    meta: [
      { title: "Assistant — Lurk" },
      { name: "description", content: "Ask Lurk to prioritize, compare and time your purchases." },
      { property: "og:title", content: "Assistant — Lurk" },
      {
        property: "og:description",
        content: "Ask Lurk to prioritize, compare and time your purchases.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Assistant,
});

const STARTERS = [
  "Help me prioritize my wishlist.",
  "What's on sale right now?",
  "What should I wait to buy?",
  "What have you learned about me?",
];

const POLL_MS = 3000;

/** Extra bits shown under an agent reply sent from this page (cards and "Remembered" chips). */
interface Extras {
  items?: WishlistItem[];
  notes?: string[];
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });

/**
 * One conversation with the agent, shared with the Telegram bot: messages sent on Telegram show up here
 * within a few seconds, and messages sent here go to the same agent with the same memory.
 */
function Assistant() {
  const { items, refresh } = useStore();
  const { q } = Route.useSearch();
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [extras, setExtras] = useState<Record<string, Extras>>({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearNote, setClearNote] = useState<string | null>(null);

  async function clearAll() {
    setConfirmClear(false);
    try {
      const r = await clearConversation();
      setExtras({});
      await reload();
      setClearNote(
        r.telegramTooOld
          ? `Cleared here and in Telegram. ${r.telegramTooOld} Telegram message${r.telegramTooOld === 1 ? " is" : "s are"} older than 48 hours and Telegram won't let the bot delete ${r.telegramTooOld === 1 ? "it" : "them"}.`
          : "Cleared here and in Telegram.",
      );
    } catch (e) {
      setError(`Couldn't clear the chat (${(e as Error).message}).`);
    }
  }

  const reload = useCallback(async () => {
    try {
      const r = await loadConversation();
      setLines(r.messages);
      setError(null);
      return r.messages;
    } catch (e) {
      setError(`Couldn't load the conversation (${(e as Error).message}). Is the Lurk app running?`);
      return null;
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void reload();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [reload]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setDraft("");
    setBusy(true);
    setPending(question);
    try {
      const r = await askAgent(question);
      const fresh = await reload();
      // Attach cards and chips to the agent reply we just got.
      const reply = [...(fresh ?? [])].reverse().find((m) => m.role === "agent" && m.channel === "web");
      const shown = r.showItems.map((id) => items.find((i) => i.id === id)).filter((i): i is WishlistItem => !!i);
      const notes = [...r.remembered.map((m) => `Remembered: ${m}`), ...r.learned.map((m) => `Learned: ${m}`), ...r.moved.map((m) => `Moved: ${m}`)];
      if (reply && (shown.length || notes.length)) setExtras((prev) => ({ ...prev, [reply.id]: { ...(shown.length ? { items: shown } : {}), notes } }));
      if (notes.length) void refresh();
    } catch (e) {
      setError(`I couldn't reach the Lurk app (${(e as Error).message}). Is it running?`);
    } finally {
      setPending(null);
      setBusy(false);
    }
  }

  // A question typed on Home arrives as ?q=; ask it once.
  useEffect(() => {
    if (q && asked.current !== q) {
      asked.current = q;
      void send(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const lastId = lines[lines.length - 1]?.id;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [lastId, pending]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(draft);
  }

  return (
    <AppShell tone="white" width="narrow">
      <header className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="text-3xl font-extrabold tracking-[-0.03em] sm:text-4xl">Your chat with Lurk</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            The same conversation as on Telegram (@lurkagentbot). Write here or there; it all lands in one place.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-[12px] font-medium text-muted-foreground">
            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
            Live
          </span>
          {lines.length > 0 && !confirmClear ? (
            <Button variant="secondary" size="sm" onClick={() => setConfirmClear(true)}>
              <Trash2 />
              Clear chat
            </Button>
          ) : null}
        </div>
      </header>

      {confirmClear ? (
        <div role="alertdialog" aria-label="Clear chat" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-secondary px-4 py-3">
          <p className="text-[15px]">Clear the whole conversation here and in Telegram? Lurk keeps what it learned about you.</p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button size="sm" className="bg-destructive text-white hover:bg-destructive/90" onClick={() => void clearAll()}>
              Clear everywhere
            </Button>
          </div>
        </div>
      ) : null}
      {clearNote ? <p className="mt-4 text-sm text-muted-foreground">{clearNote}</p> : null}

      {error ? <p role="alert" className="mt-5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p> : null}

      {loaded && lines.length === 0 && !pending ? (
        <div className="pt-12 text-center">
          <Logo wordmark={false} className="justify-center [&_svg]:size-12" />
          <p className="mt-4 text-lg text-muted-foreground">No messages yet. Say hi here or on Telegram.</p>
        </div>
      ) : (
        <ol className="mt-8 space-y-4" aria-live="polite">
          {lines.map((m, i) => {
            const prev = lines[i - 1];
            const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
            const x = extras[m.id];
            return (
              <li key={m.id}>
                {newDay ? (
                  <p className="mb-4 text-center text-[12px] font-medium text-muted-foreground">
                    {new Date(m.createdAt).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
                  </p>
                ) : null}
                <div className={m.role === "user" ? "flex flex-col items-end" : "flex flex-col items-start"}>
                  <p
                    className={
                      m.role === "user"
                        ? "w-fit max-w-[85%] whitespace-pre-line rounded-3xl rounded-br-lg bg-brand px-4 py-2.5 text-[15px] text-brand-foreground"
                        : "w-fit max-w-[90%] whitespace-pre-line rounded-3xl rounded-bl-lg bg-background px-4 py-2.5 text-[15px] leading-relaxed shadow-soft"
                    }
                  >
                    {m.text}
                  </p>
                  <span className="mt-1 px-2 text-[11px] text-muted-foreground">
                    {m.role === "user" ? "You" : "Lurk"} · {m.channel === "telegram" ? "Telegram" : "Web"} · {timeOf(m.createdAt)}
                  </span>
                  {x?.notes && x.notes.length > 0 ? (
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {x.notes.map((n) => (
                        <li key={n} className="rounded-full bg-brand-soft px-3 py-1 text-[12.5px] font-medium text-brand">
                          {n}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {x?.items ? (
                    <div className="no-scrollbar -mx-5 mt-2 flex max-w-full gap-3 overflow-x-auto px-5 pb-3">
                      {x.items.map((item) => (
                        <MiniCard key={item.id} item={item} className="bg-background shadow-none" />
                      ))}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
          {pending ? (
            <>
              <li className="flex flex-col items-end">
                <p className="w-fit max-w-[85%] whitespace-pre-line rounded-3xl rounded-br-lg bg-brand px-4 py-2.5 text-[15px] text-brand-foreground opacity-80">{pending}</p>
              </li>
              <li className="flex flex-col items-start">
                <p className="w-fit animate-pulse rounded-3xl rounded-bl-lg bg-background px-4 py-2.5 text-[15px] text-muted-foreground shadow-soft">Thinking…</p>
              </li>
            </>
          ) : null}
        </ol>
      )}

      {lines.length === 0 ? (
      <div className="mt-8">
        <ul className="flex flex-wrap justify-center gap-2">
          {STARTERS.map((starter) => (
            <li key={starter}>
              <button
                type="button"
                onClick={() => void send(starter)}
                disabled={busy}
                className="cursor-pointer rounded-full bg-background px-4 py-2.5 text-sm font-medium transition-colors duration-200 hover:bg-brand-soft hover:text-brand"
              >
                {starter}
              </button>
            </li>
          ))}
        </ul>
      </div>
      ) : null}
      <div ref={endRef} className="h-24" />

      <div className="fixed inset-x-0 bottom-22 z-30 px-3 md:bottom-6">
        <form
          onSubmit={onSubmit}
          className="glass mx-auto flex max-w-2xl items-center gap-2 rounded-full p-1.5 pl-5"
        >
          <label htmlFor="message" className="sr-only">
            Message Lurk
          </label>
          <input
            id="message"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message Lurk"
            autoComplete="off"
            className="h-11 min-w-0 flex-1 bg-transparent text-base placeholder:text-muted-foreground focus-visible:outline-0"
          />
          <Button type="submit" size="icon" variant="brand" aria-label="Send" disabled={!draft.trim() || busy}>
            <ArrowUp />
          </Button>
        </form>
      </div>
    </AppShell>
  );
}
