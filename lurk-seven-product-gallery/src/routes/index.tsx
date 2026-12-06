import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Bookmark, Check, MessageCircle, Puzzle, Sparkles } from "lucide-react";
import { useState } from "react";

import { DemoBadge } from "@/components/lurk/DemoBadge";
import { Logo } from "@/components/lurk/Logo";
import { ProductImage } from "@/components/lurk/ProductImage";
import { Button } from "@/components/ui/button";
import { EXTENSION, useStore } from "@/lib/store";
import { formatPrice, savingsOf } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

const TITLE = "Lurk — Shop smarter. On your terms.";
const DESCRIPTION =
  "Save what you love. Lurk finds the best value, figures out the right timing, and helps you prioritize what matters.";

// No og:image here: hosting supplies the share preview for the home page.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const STEPS = [
  {
    icon: Bookmark,
    title: "See something you like?",
    text: "Save it from anywhere.",
  },
  {
    icon: MessageCircle,
    title: "Tell us why.",
    text: "Add a little context, if you want.",
  },
  {
    icon: Sparkles,
    title: "We've got it from here.",
    text: "Your agent finds opportunities and keeps you updated.",
  },
];

function Landing() {
  return (
    <div className="min-h-dvh overflow-x-clip bg-background">
      <header className="fixed inset-x-0 top-4 z-40 flex justify-center px-4">
        <nav
          aria-label="Main"
          className="glass flex w-full max-w-xl items-center justify-between rounded-full p-1.5 pl-4"
        >
          <Link to="/" aria-label="Lurk">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <a
              href="#how-it-works"
              className="hidden rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:block"
            >
              How it works
            </a>
            <Button asChild>
              <Link to="/wishlist">Get started</Link>
            </Button>
          </div>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-5xl px-5 pb-16 pt-28 text-center sm:pt-28">
          <h1 className="animate-rise mx-auto max-w-3xl text-balance text-5xl font-extrabold leading-[1.02] tracking-[-0.04em] sm:text-7xl">
            Shop smarter. <span className="text-brand">On your terms.</span>
          </h1>
          <p
            className="animate-rise mx-auto mt-4 max-w-xl text-pretty text-lg text-muted-foreground sm:text-xl"
            style={{ animationDelay: "80ms" }}
          >
            Save what you love. We'll find the best value, figure out the right timing, and help you
            prioritize what matters.
          </p>
          <div
            className="animate-rise mt-6 flex flex-wrap items-center justify-center gap-3"
            style={{ animationDelay: "160ms" }}
          >
            <Button asChild size="lg" variant="brand">
              <Link to="/wishlist">
                Get started
                <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="glass">
              <a href={`/${EXTENSION.file}`} download={EXTENSION.file}>
                <Puzzle />
                Get the extension
              </a>
            </Button>
          </div>

          <Preview />
        </section>

        <section id="how-it-works" className="mx-auto max-w-5xl scroll-mt-28 px-5 pb-28">
          <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">
            How it works
          </h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="rounded-[2rem] bg-surface p-7 shadow-soft">
                <div className="flex items-center justify-between">
                  <span className="flex size-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                    <step.icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                    {i + 1}
                  </span>
                </div>
                <h3 className="mt-6 text-xl font-bold tracking-tight">{step.title}</h3>
                <p className="mt-1.5 text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>

          <div className="mt-16 text-center">
            <p className="text-2xl font-bold tracking-tight sm:text-3xl">
              Still love it? Let's find the best deal.
            </p>
            <Button asChild size="lg" className="mt-6">
              <Link to="/wishlist">Get started</Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-5xl items-center justify-between px-5 pb-10 text-sm text-muted-foreground">
        <Logo />
        <span>You stay in control of every decision.</span>
      </footer>
    </div>
  );
}

const STAGES = ["Saved", "Your note", "Recommendation"] as const;

/** Click-through of one of your real saved items turning into a recommendation. */
function Preview() {
  const [stage, setStage] = useState(0);
  const { items } = useStore();
  const item = items.find((i) => i.note && i.price > 0) ?? items[0];
  if (!item) return null;

  return (
    <div
      className="animate-rise relative mx-auto mt-8 max-w-3xl text-left"
      style={{ animationDelay: "240ms" }}
    >
      <div
        aria-hidden="true"
        className="absolute -inset-x-10 -top-10 bottom-0 -z-10 rounded-full bg-brand-soft blur-3xl"
      />
      <div className="rounded-[1.75rem] bg-surface p-3 shadow-float">
        <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-4 sm:grid-cols-[20rem_minmax(0,1fr)] sm:gap-6">
          <div className="group relative">
            <ProductImage src={item.image} alt={item.name} priority className="rounded-[1.75rem]" />
            <DemoBadge
              label="From your wishlist"
              className="mt-2 text-[10px] sm:absolute sm:left-2 sm:top-2 sm:mt-0"
            />
          </div>

          <div className="flex min-w-0 flex-col pb-1 sm:py-1 sm:pr-1">
            <p className="text-sm text-muted-foreground">{item.brand}</p>
            <h2 className="text-lg font-bold leading-snug tracking-tight">{item.name}</h2>

            <div key={stage} className="animate-rise mt-4 min-h-28 flex-1">
              {stage === 0 ? (
                <>
                  <p className="text-3xl font-bold tabular-nums tracking-tight">
                    {formatPrice(item.savedPrice, item.currency)}
                  </p>
                  <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Check className="size-4 text-success" aria-hidden="true" />
                    Saved to your wishlist
                  </p>
                </>
              ) : null}
              {stage === 1 ? (
                <>
                  <p className="text-sm font-semibold text-muted-foreground">
                    What made you want this?
                  </p>
                  <p className="mt-2 rounded-2xl bg-secondary/70 px-4 py-3 text-[15px]">
                    “{item.note}”
                  </p>
                </>
              ) : null}
              {stage === 2 ? (
                <>
                  <p className="text-sm font-semibold text-brand">{item.recommendation.title}</p>
                  <p className="mt-1 flex items-baseline gap-2 tabular-nums">
                    <span className="text-3xl font-bold tracking-tight">
                      {formatPrice(item.price, item.currency)}
                    </span>
                    <span className="text-muted-foreground line-through">
                      {formatPrice(item.savedPrice, item.currency)}
                    </span>
                    <span className="text-sm font-semibold text-success">
                      {formatPrice(savingsOf(item), item.currency)} less
                    </span>
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {item.recommendation.reasoning}
                  </p>
                </>
              ) : null}
            </div>

            <div
              role="tablist"
              aria-label="Follow the item"
              className="glass mt-3 flex rounded-full p-1"
            >
              {STAGES.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={stage === i}
                  onClick={() => setStage(i)}
                  className={cn(
                    "h-8 flex-1 cursor-pointer rounded-full px-1 text-[10px] sm:text-xs font-semibold transition-colors duration-200",
                    stage === i
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
