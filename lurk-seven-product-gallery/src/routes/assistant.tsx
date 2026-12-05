import { createFileRoute } from "@tanstack/react-router";
import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { AppShell } from "@/components/lurk/AppShell";
import { Logo } from "@/components/lurk/Logo";
import { MiniCard } from "@/components/lurk/MiniCard";
import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { askAgent, useStore } from "@/lib/store";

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
  "Remind me on Friday evening to check my list.",
  "What have you learned about me?",
];

interface Message {
  id: number;
  from: "user" | "lurk";
  text: string;
  items?: WishlistItem[];
  notes?: string[];
  pending?: boolean;
}

function Assistant() {
  const { items, refresh } = useStore();
  const { q } = Route.useSearch();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);
  const asked = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  /** Every message goes to the real Lurk agent (the same one as the Telegram bot). */
  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    const userId = nextId.current++;
    const replyId = nextId.current++;
    setMessages((prev) => [
      ...prev,
      { id: userId, from: "user", text: question },
      { id: replyId, from: "lurk", text: "Thinking…", pending: true },
    ]);
    setDraft("");
    setBusy(true);
    try {
      const r = await askAgent(question);
      const shown = r.showItems.map((id) => items.find((i) => i.id === id)).filter((i): i is WishlistItem => !!i);
      const notes = [
        ...r.remembered.map((m) => `Remembered: ${m}`),
        ...r.learned.map((m) => `Learned: ${m}`),
        ...r.moved.map((m) => `Moved: ${m}`),
      ];
      setMessages((prev) => prev.map((m) => (m.id === replyId ? { id: replyId, from: "lurk", text: r.reply, ...(shown.length ? { items: shown } : {}), notes } : m)));
      if (notes.length) void refresh();
    } catch (e) {
      setMessages((prev) =>
        prev.map((m) => (m.id === replyId ? { id: replyId, from: "lurk", text: `I couldn't reach the Lurk app (${(e as Error).message}). Is it running?` } : m)),
      );
    } finally {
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

  useEffect(() => {
    if (messages.length > 0) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(draft);
  }

  return (
    <AppShell tone="white" width="narrow">
      {messages.length === 0 ? (
        <div className="pt-6 text-center sm:pt-14">
          <Logo wordmark={false} className="justify-center [&_svg]:size-12" />
          <h1 className="mt-6 text-4xl font-extrabold tracking-[-0.035em] sm:text-5xl">
            How can I help?
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            Your Lurk agent knows your wishlist, prices and what you like.
          </p>
        </div>
      ) : (
        <>
          <h1 className="sr-only">Assistant</h1>
          <ol className="space-y-5" aria-live="polite">
            {messages.map((m) => (
              <li key={m.id} className="animate-rise">
                {m.from === "user" ? (
                  <p className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-lg bg-secondary px-4 py-2.5 text-[15px]">
                    {m.text}
                  </p>
                ) : (
                  <div>
                    <p className={`max-w-[92%] whitespace-pre-line text-[17px] leading-relaxed ${m.pending ? "animate-pulse text-muted-foreground" : ""}`}>{m.text}</p>
                    {m.notes && m.notes.length > 0 ? (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {m.notes.map((n) => (
                          <li key={n} className="rounded-full bg-brand-soft px-3 py-1 text-[12.5px] font-medium text-brand">
                            {n}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {m.items ? (
                      <div className="no-scrollbar -mx-5 mt-3 flex gap-3 overflow-x-auto px-5 pb-3">
                        {m.items.map((item) => (
                          <MiniCard key={item.id} item={item} className="bg-background shadow-none" />
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </>
      )}

      <div className={messages.length === 0 ? "mt-10" : "mt-8"}>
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
            placeholder="Ask Lurk anything"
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
