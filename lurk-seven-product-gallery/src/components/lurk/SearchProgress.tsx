import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import type { ItemSearch } from "@/lib/demo-data";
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

/** Placeholders where offers and alternatives will appear. */
export function SearchSkeletons() {
  return (
    <>
      <section className="rounded-[2rem] bg-surface p-7 shadow-soft" aria-hidden="true">
        <Skeleton className="h-6 w-32 rounded-full" />
        <ul className="mt-5 space-y-4">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="flex items-center justify-between gap-4"
              style={{ animationDelay: `${i * 120}ms` }}
            >
              <div className="space-y-2">
                <Skeleton className="h-4 w-28 rounded-full" />
                <Skeleton className="h-3 w-40 rounded-full" />
              </div>
              <Skeleton className="h-4 w-20 rounded-full" />
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-[2rem] bg-surface p-7 shadow-soft" aria-hidden="true">
        <Skeleton className="h-6 w-36 rounded-full" />
        <ul className="mt-5 space-y-3">
          {[0, 1].map((i) => (
            <li key={i} className="flex items-center gap-4 rounded-3xl bg-secondary/50 p-3">
              <Skeleton className="size-16 shrink-0 rounded-2xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-16 rounded-full" />
                <Skeleton className="h-4 w-3/4 rounded-full" />
                <Skeleton className="h-3 w-24 rounded-full" />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/** After a search that didn't finish. */
export function SearchFailed({ className }: { className?: string }) {
  return (
    <p className={cn("rounded-[2rem] bg-surface p-7 text-muted-foreground shadow-soft", className)}>
      The store search didn't finish this time. I'll try again in tomorrow's check.
    </p>
  );
}
