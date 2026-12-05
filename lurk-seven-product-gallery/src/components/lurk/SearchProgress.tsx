import { Check, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import type { ItemSearch } from "@/lib/demo-data";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type StepState = "done" | "active" | "waiting";

/** "1:05" from milliseconds. */
function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Seconds since `startedAt`, ticking on the client only (no server/browser mismatch). */
function useElapsed(startedAt: string | null): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now == null || !startedAt) return null;
  return now - Date.parse(startedAt);
}

function StepIcon({ state }: { state: StepState }) {
  if (state === "done") {
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground">
        <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
      </span>
    );
  }
  if (state === "active") {
    return (
      <span className="relative grid size-6 shrink-0 place-items-center" aria-hidden="true">
        <span className="absolute inset-0 rounded-full border-2 border-brand/20" />
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-brand" />
      </span>
    );
  }
  return (
    <span
      className="mx-[9px] size-1.5 shrink-0 rounded-full bg-muted-foreground/40"
      aria-hidden="true"
    />
  );
}

/**
 * Shown on an item while Lurk searches the stores for it (1–4 minutes). Steps are marked from real signals:
 * the note is "done" once the agent has read it; the three searches then run side by side, so they're
 * shown as running together until the results arrive (the page refreshes itself every few seconds).
 */
export function SearchProgress({ search, className }: { search: ItemSearch; className?: string }) {
  const elapsed = useElapsed(search.startedAt);
  const searching = search.understood ? "active" : "waiting";
  const steps: { label: string; detail: string; state: StepState }[] = [
    {
      label: "Reading why you want it",
      detail: "Your note decides how far to look.",
      state: search.understood ? "done" : "active",
    },
    {
      label: "Finding this exact product at other stores",
      detail: "By part number, barcode and name.",
      state: searching,
    },
    {
      label: "Picking alternatives worth comparing",
      detail: "Specific models that fit what you need.",
      state: searching,
    },
    {
      label: "Checking the price on every store page",
      detail: "Prices come only from the stores themselves.",
      state: searching,
    },
  ];

  return (
    <section
      className={cn("animate-rise overflow-hidden rounded-[2rem] bg-brand-soft p-7", className)}
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex items-start gap-4">
        <span
          className="relative mt-0.5 grid size-11 shrink-0 place-items-center"
          aria-hidden="true"
        >
          <span className="absolute inset-0 animate-ping rounded-full bg-brand/25 [animation-duration:2.2s]" />
          <span className="relative size-3.5 rounded-full bg-brand" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Looking around the stores…
          </h2>
          <p className="mt-1 text-[15px] text-foreground/70 tabular-nums">
            {elapsed != null ? `${clock(elapsed)} so far · ` : ""}
            usually 2–4 minutes. You can leave this page; I'll keep going.
          </p>
        </div>
      </div>

      {/* Indeterminate: we don't know how far along the stores are, so no fake percentage. */}
      <div
        className="mt-6 h-1.5 overflow-hidden rounded-full bg-brand/15"
        role="progressbar"
        aria-label="Searching the stores"
      >
        <div className="h-full w-1/3 rounded-full bg-brand animate-[lurk-scan_1.6s_ease-in-out_infinite]" />
      </div>

      <ol className="mt-6 space-y-3.5">
        {steps.map((s) => (
          <li key={s.label} className="flex items-start gap-3">
            <StepIcon state={s.state} />
            <div className="min-w-0">
              <p
                className={cn(
                  "text-[15px] font-semibold leading-6",
                  s.state === "waiting" && "text-foreground/50",
                )}
              >
                {s.label}
              </p>
              <p className="text-sm text-foreground/60">{s.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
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

/** The Best offers section while other stores are being checked: rows shaped like store · delivery · price. */
export function OffersLoading({ className }: { className?: string }) {
  return (
    <section
      className={cn("rounded-[2rem] bg-surface p-7 shadow-soft", className)}
      aria-busy="true"
    >
      <LoadingTitle
        title="Checking other stores for a better price…"
        hint="Every price is read from the store's own page."
      />
      <ul className="mt-4" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <li
            key={i}
            className="flex items-center justify-between gap-4 border-b py-3.5 last:border-b-0 last:pb-0"
          >
            <div className="space-y-2">
              <Skeleton
                className="h-4 w-28 rounded-full"
                style={{ animationDelay: `${i * 150}ms` }}
              />
              <Skeleton
                className="h-3 w-40 rounded-full"
                style={{ animationDelay: `${i * 150 + 75}ms` }}
              />
            </div>
            <Skeleton
              className="h-4 w-20 rounded-full"
              style={{ animationDelay: `${i * 150}ms` }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Alternatives section while the agent's picks are being searched: cards shaped like the real ones. */
export function AlternativesLoading({ className }: { className?: string }) {
  return (
    <section
      className={cn("rounded-[2rem] bg-surface p-7 shadow-soft", className)}
      aria-busy="true"
    >
      <LoadingTitle
        title="We are looking for better alternatives for you…"
        hint="Specific models that fit what you told me, checked at real stores."
      />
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
