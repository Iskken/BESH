import { createFileRoute } from "@tanstack/react-router";
import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { AppShell } from "@/components/lurk/AppShell";
import { Logo } from "@/components/lurk/Logo";
import { MiniCard } from "@/components/lurk/MiniCard";
import { ProductImage } from "@/components/lurk/ProductImage";
import { Button } from "@/components/ui/button";
import type { Alternative, WishlistItem } from "@/lib/demo-data";
import { useStore } from "@/lib/store";
import { formatPrice, pickWithinBudget, suggestOrder, upcoming } from "@/lib/wishlist";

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
  "What can I buy with €300?",
  "Find a better deal for these shoes.",
  "What should I wait to buy?",
  "Find a birthday gift.",
];

interface Message {
  id: number;
  from: "user" | "lurk";
  text: string;
  items?: WishlistItem[];
  compare?: { item: WishlistItem; alt: Alternative };
}

type Reply = Omit<Message, "id" | "from">;

/**
 * Answers from the user's own wishlist only. Open-ended questions need the live assistant
 * service; until it is connected we say so instead of inventing an answer.
 */
function answer(question: string, items: WishlistItem[]): Reply {
  const q = question.toLowerCase();
  if (items.length === 0) {
    return { text: "Your wishlist is empty. Save something you love and I'll take a look." };
  }

  const budget = /(?:€\s*|eur\s*)(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*(?:€|eur|euro)/.exec(q);
  const amount = budget ? Number((budget[1] ?? budget[2] ?? "").replace(",", ".")) : NaN;
  if (Number.isFinite(amount)) {
    const { picked, spent, left } = pickWithinBudget(items, amount);
    if (picked.length === 0) {
      return {
        text: `Nothing on your wishlist fits ${formatPrice(amount)} right now. No rush. I'll keep watching.`,
      };
    }
    return {
      text: `Let's make your ${formatPrice(amount)} go further. This comes to ${formatPrice(spent)}, with ${formatPrice(left)} left over.`,
      items: picked,
    };
  }

  if (q.includes("priorit")) {
    return {
      text: "Here's the order I'd suggest: your priorities first, then what has a date on it, then the best prices. It's only a suggestion. Your order always wins.",
      items: suggestOrder(items).slice(0, 4),
    };
  }

  if (q.includes("shoe") || q.includes("sneaker") || q.includes("better deal")) {
    const item = items.find((i) => i.alternatives.length > 0 && /sneaker|shoe/i.test(i.name));
    const alt = item?.alternatives[0];
    if (item && alt) {
      return {
        text: `Same idea, ${formatPrice(item.price - alt.price)} less. Still love the original? That's fine too.`,
        compare: { item, alt },
      };
    }
    return { text: "I don't have a cheaper match for shoes on your wishlist yet." };
  }

  if (q.includes("wait")) {
    const waiting = items.filter((i) => i.status === "watching" || i.status === "later");
    return waiting.length > 0
      ? { text: "Worth the wait. Nothing is pushing you to buy these yet.", items: waiting }
      : { text: "Nothing needs waiting on right now." };
  }

  if (q.includes("gift") || q.includes("birthday")) {
    const gifts = upcoming(items).filter((i) => i.occasion);
    return gifts.length > 0
      ? { text: "You already saved something for an occasion coming up.", items: gifts }
      : { text: "No gifts saved yet. Add one and tell me who it's for." };
  }

  return {
    text: "I can't search for new things yet: live search isn't connected in this preview. I can already help with what's on your wishlist. Try one of the questions below.",
  };
}

function Assistant() {
  const { items } = useStore();
  const { q } = Route.useSearch();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const nextId = useRef(0);
  const asked = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  function send(text: string) {
    const question = text.trim();
    if (!question) return;
    const reply = answer(question, items);
    setMessages((prev) => [
      ...prev,
      { id: nextId.current++, from: "user", text: question },
      { id: nextId.current++, from: "lurk", ...reply },
    ]);
    setDraft("");
  }

  // A question typed on Home arrives as ?q=; ask it once.
  useEffect(() => {
    if (q && asked.current !== q) {
      asked.current = q;
      send(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => {
    if (messages.length > 0) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(draft);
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
            Ask about anything on your wishlist.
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
                    <p className="max-w-[92%] text-[17px] leading-relaxed">{m.text}</p>
                    {m.items ? (
                      <div className="no-scrollbar -mx-5 mt-3 flex gap-3 overflow-x-auto px-5 pb-3">
                        {m.items.map((item) => (
                          <MiniCard key={item.id} item={item} className="bg-background shadow-none" />
                        ))}
                      </div>
                    ) : null}
                    {m.compare ? <Compare {...m.compare} /> : null}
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
                onClick={() => send(starter)}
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
          <Button type="submit" size="icon" variant="brand" aria-label="Send" disabled={!draft.trim()}>
            <ArrowUp />
          </Button>
        </form>
      </div>
    </AppShell>
  );
}

function Compare({ item, alt }: { item: WishlistItem; alt: Alternative }) {
  const sides = [
    { label: "You saved", name: item.name, image: item.image, price: item.price },
    { label: "Alternative", name: alt.name, image: alt.image, price: alt.price },
  ];
  return (
    <div className="mt-3 grid grid-cols-2 gap-3">
      {sides.map((side) => (
        <div key={side.label} className="group rounded-[1.75rem] bg-background p-2.5">
          <ProductImage src={side.image} alt={side.name} className="rounded-[1.25rem]" />
          <div className="px-1.5 pb-1.5 pt-3">
            <p className="text-[12px] font-semibold text-muted-foreground">{side.label}</p>
            <p className="truncate text-sm font-semibold">{side.name}</p>
            <p className="text-sm font-semibold tabular-nums">{formatPrice(side.price)}</p>
          </div>
        </div>
      ))}
      <p className="col-span-2 text-sm text-muted-foreground">{alt.why}</p>
    </div>
  );
}
