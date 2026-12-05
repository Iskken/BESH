import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowUp, Camera, ChevronRight, Link2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import { AppShell } from "@/components/lurk/AppShell";
import { MiniCard } from "@/components/lurk/MiniCard";
import { ProductImage } from "@/components/lurk/ProductImage";
import { eyebrow } from "@/components/lurk/ui";
import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { useStore } from "@/lib/store";
import { formatDay, formatPrice, savingsOf, upcoming } from "@/lib/wishlist";

export const Route = createFileRoute("/today")({
  head: () => ({
    meta: [
      { title: "Home — Lurk" },
      { name: "description", content: "What your shopping agent has been working on for you." },
      { property: "og:title", content: "Home — Lurk" },
      {
        property: "og:description",
        content: "What your shopping agent has been working on for you.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Today,
});

/** One short, conversational line per item worth mentioning. */
function updateFor(item: WishlistItem): string | null {
  if (item.id === "aria-headphones" && savingsOf(item) > 0)
    return `Found your headphones for ${formatPrice(savingsOf(item))} less.`;
  if (item.id === "dome-lamp" && item.deadline)
    return "Your friend's birthday is coming up. Let's get that gift sorted.";
  if (item.id === "court-sneakers" && item.alternatives.length > 0)
    return "Found a cheaper alternative to those sneakers.";
  return null;
}

function Today() {
  const { items, openAdd } = useStore();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  const updates = items.flatMap((item) => {
    const text = updateFor(item);
    return text ? [{ item, text }] : [];
  });
  const attention = items.filter((i) => savingsOf(i) > 0 || i.status === "alternative" || i.priority);
  const comingUp = upcoming(items);

  function onAsk(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (/^https?:\/\/\S+$/i.test(q)) {
      openAdd("link");
      return;
    }
    void navigate({ to: "/assistant", search: { q } });
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="animate-rise text-balance text-4xl font-extrabold leading-[1.05] tracking-[-0.035em] sm:text-6xl">
          Good things are worth finding.
        </h1>
        <p className="animate-rise mt-4 text-lg text-muted-foreground" style={{ animationDelay: "60ms" }}>
          Here's what I've been working on for you.
        </p>

        <form
          onSubmit={onAsk}
          className="glass animate-rise mt-8 flex items-center gap-1 rounded-full p-1.5 pl-5 text-left"
          style={{ animationDelay: "120ms" }}
        >
          <label htmlFor="ask" className="sr-only">
            What are you looking for?
          </label>
          <input
            id="ask"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="What are you looking for?"
            autoComplete="off"
            className="h-11 min-w-0 flex-1 bg-transparent text-base placeholder:text-muted-foreground focus-visible:outline-0"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Add a product link"
            onClick={() => openAdd("link")}
          >
            <Link2 />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Add a photo"
            onClick={() => openAdd("photo")}
          >
            <Camera />
          </Button>
          <Button type="submit" size="icon" variant="brand" aria-label="Ask">
            <ArrowUp />
          </Button>
        </form>
      </div>

      <section aria-labelledby="updates" className="mx-auto mt-14 max-w-2xl">
        <h2 id="updates" className={eyebrow}>
          Latest
        </h2>
        {updates.length > 0 ? (
          <ul className="mt-3 overflow-hidden rounded-[1.75rem] bg-surface shadow-soft">
            {updates.map(({ item, text }) => (
              <li key={item.id} className="border-b last:border-b-0">
                <Link
                  to="/wishlist/$id"
                  params={{ id: item.id }}
                  className="group flex items-center gap-3.5 p-3 transition-colors hover:bg-secondary/50"
                >
                  <ProductImage src={item.image} alt="" className="size-12 shrink-0 rounded-xl" />
                  <span className="min-w-0 flex-1 text-[15px] font-medium">{text}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-[1.75rem] bg-surface p-6 text-muted-foreground shadow-soft">
            Nothing new right now. No rush. I'll keep watching.
          </p>
        )}
      </section>

      {attention.length > 0 ? (
        <section aria-labelledby="attention" className="mt-14">
          <div className="mx-auto flex max-w-2xl items-baseline justify-between">
            <h2 id="attention" className="text-2xl font-bold tracking-tight">
              Worth your attention
            </h2>
            <Link to="/wishlist" className="text-sm font-semibold text-brand hover:underline">
              See wishlist
            </Link>
          </div>
          <div className="no-scrollbar -mx-5 mt-4 flex gap-3 overflow-x-auto px-5 pb-4 md:justify-center">
            {attention.map((item) => (
              <MiniCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="coming-up" className="mx-auto mt-10 max-w-2xl">
        <h2 id="coming-up" className="text-2xl font-bold tracking-tight">
          Coming up
        </h2>
        {comingUp.length > 0 ? (
          <ul className="mt-4 overflow-hidden rounded-[1.75rem] bg-surface shadow-soft">
            {comingUp.map((item) => (
              <li key={item.id} className="border-b last:border-b-0">
                <Link
                  to="/wishlist/$id"
                  params={{ id: item.id }}
                  className="flex items-center gap-4 p-4 transition-colors hover:bg-secondary/50"
                >
                  <span className="w-24 shrink-0 text-sm font-semibold text-brand">
                    {item.deadline ? formatDay(item.deadline) : ""}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">
                      {item.occasion ?? item.name}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">{item.name}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 rounded-[1.75rem] bg-surface p-6 text-muted-foreground shadow-soft">
            No deadlines or occasions yet. Add one to any saved item.
          </p>
        )}
      </section>
    </AppShell>
  );
}
