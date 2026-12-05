import { Clock, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import type { ItemSearch } from "@/lib/demo-data";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** "just now" / "1 min ago" since `startedAt`, refreshed on the client only (no server/browser mismatch). */
function useStartedAgo(startedAt: string | null | undefined): string | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  if (now == null || !startedAt) return null;
  const min = Math.floor((now - Date.parse(startedAt)) / 60_000);
  return min < 1 ? "just now" : `${min} min ago`;
}

/** A section's title while its content is still being searched: a pulsing sparkle and the work in progress. */
function LoadingTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div>
      <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
        <Sparkles className="size-4 shrink-0 animate-pulse text-brand" aria-hidden="true" />
        <span>{title}</span>
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

/** The Alternatives section while the agent's picks are being searched: cards shaped like the real ones. */
export function AlternativesLoading({
  startedAt,
  className,
}: {
  /** When the search started, to show how long it has been running. */
  startedAt?: string | null;
  className?: string;
}) {
  const ago = useStartedAgo(startedAt);
  return (
    <section
      className={cn("rounded-[2rem] bg-surface p-7 shadow-soft", className)}
      aria-busy="true"
    >
      <LoadingTitle
        title="We are looking for better alternatives for you…"
        hint="Specific models that fit what you told me, checked at real stores."
      />
      {/* Set expectations: this is minutes, not seconds, and nobody has to watch it. */}
      <div className="mt-4 flex items-start gap-3 rounded-2xl bg-brand-soft px-4 py-3">
        <Clock className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
        <p className="text-sm text-foreground/80">
          <span className="font-semibold text-foreground">
            This takes a few minutes, usually 2–4.
          </span>{" "}
          I search the stores, then open every product page to read its real price. You don't have
          to wait here: the results will be on this page when you come back.
          {ago ? <span className="text-muted-foreground"> Started {ago}.</span> : null}
        </p>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex items-center gap-4 rounded-3xl bg-secondary/50 p-3">
            <Skeleton
              className="size-24 shrink-0 rounded-2xl"
              style={{ animationDelay: `${i * 150}ms` }}
            />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton
                className="h-3 w-16 rounded-full"
                style={{ animationDelay: `${i * 150 + 50}ms` }}
              />
              <Skeleton
                className="h-4 w-4/5 rounded-full"
                style={{ animationDelay: `${i * 150 + 100}ms` }}
              />
              <Skeleton
                className="h-4 w-24 rounded-full"
                style={{ animationDelay: `${i * 150 + 150}ms` }}
              />
              <Skeleton
                className="h-3 w-3/5 rounded-full"
                style={{ animationDelay: `${i * 150 + 200}ms` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const PROBLEM_TEXT: Record<string, string> = {
  ai_unavailable:
    "My AI wasn't available (its usage limit was reached), so I couldn't plan the search or pick alternatives.",
  search_errors: "The search service kept failing for some queries.",
  budget: "This month's search budget is used up.",
};

/**
 * What the last search came to, when the page has nothing (or little) to show for it. A search never just
 * disappears: the user sees what was checked, why it came up short, and can search again.
 */
export function SearchOutcomeNote({
  search,
  hasResults,
  onRetry,
  className,
}: {
  search: ItemSearch;
  /** The page shows other stores or alternatives. */
  hasResults: boolean;
  onRetry: () => void;
  className?: string;
}) {
  const o = search.outcome ?? null;
  const stuck = search.state === "failed";
  const failed = stuck || o?.status === "failed";
  const problems = (o?.problems ?? []).map((p) => PROBLEM_TEXT[p]).filter((t): t is string => !!t);

  // A finished search with nothing on the page, even one from before outcomes were recorded, offers a retry.
  const nothingShown = !failed && !hasResults && search.state === "ready";
  if (!failed && !nothingShown && (!o || (hasResults && !problems.length))) return null;

  let title: string;
  let body: string[];
  if (failed) {
    title = "The store search didn't finish.";
    body = problems.length
      ? problems
      : [
          stuck
            ? "It stopped before it could save anything."
            : "Something went wrong while searching.",
        ];
  } else if (!hasResults) {
    title = "I couldn't find this at another store yet.";
    body = [
      !o
        ? "I haven't found other stores or alternatives for it so far."
        : o.pagesChecked > 0
          ? `I checked ${o.pagesChecked} store pages; none of them sold this product with a price I could read.`
          : "The search came back without store pages I could read.",
      ...problems,
    ];
  } else {
    title = "Some of the search was limited.";
    body = problems;
  }

  return (
    <section
      className={cn(
        "animate-rise rounded-[2rem] p-7",
        failed ? "bg-destructive/10" : "bg-surface shadow-soft",
        className,
      )}
      role={failed ? "alert" : "status"}
    >
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      {body.map((line) => (
        <p key={line} className="mt-2 max-w-2xl text-[15px] text-foreground/75">
          {line}
        </p>
      ))}
      <Button className="mt-5" variant={failed ? "brand" : "secondary"} onClick={onRetry}>
        <RefreshCw />
        {failed ? "Try again" : "Search again"}
      </Button>
    </section>
  );
}

/** Results were saved but the page doesn't show them yet: it's being rebuilt. */
export function SearchRebuilding({ className }: { className?: string }) {
  return (
    <section
      className={cn("rounded-[2rem] bg-brand-soft p-7", className)}
      aria-live="polite"
      aria-busy="true"
    >
      <p className="inline-flex items-center gap-3 text-[15px] font-semibold">
        <span className="relative grid size-5 place-items-center" aria-hidden="true">
          <span className="absolute inset-0 rounded-full border-2 border-brand/20" />
          <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-brand" />
        </span>
        Found results. Getting them ready…
      </p>
    </section>
  );
}
