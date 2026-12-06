import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronDown, Lightbulb, RotateCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import type { PlanDecision, PlanItem } from "@/lib/demo-data";
import { useStore } from "@/lib/store";
import { formatPrice } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

/** How each decision reads, in the plan's order (act first, watch, then the ones to reconsider). */
export const DECISION: Record<PlanDecision, { label: string; tone: string }> = {
  buy_now: { label: "Buy now", tone: "bg-success/15 text-success" },
  buy_by: { label: "Buy by", tone: "bg-brand-soft text-brand" },
  consider_alternative: { label: "Consider instead", tone: "bg-brand-soft text-brand" },
  wait: { label: "Wait", tone: "bg-secondary text-muted-foreground" },
  drop: { label: "Maybe skip", tone: "bg-secondary text-muted-foreground" },
};
const ORDER: PlanDecision[] = ["buy_now", "buy_by", "consider_alternative", "drop", "wait"];

export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The option the plan points at: store, price (from the offer data) and a link to it. */
export function PlanOption({ item }: { item: PlanItem }) {
  const o = item.option;
  if (!o || item.decision === "wait" || item.decision === "drop") return null;
  const text = (
    <>
      {o.kind === "alternative" ? `${o.title.slice(0, 48)} · ` : ""}
      {o.store}
      {o.total != null ? ` · ${formatPrice(o.total)}` : ""}
      {o.vsSaved != null && o.vsSaved !== 0
        ? ` (${formatPrice(Math.abs(o.vsSaved))} ${o.vsSaved < 0 ? "less" : "more"} than where you saved it)`
        : ""}
    </>
  );
  return o.url ? (
    <a
      href={o.url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-1.5 inline-flex max-w-full items-center gap-1 truncate rounded-full bg-surface px-2.5 py-1 text-[12px] font-medium shadow-soft hover:text-brand"
    >
      <span className="truncate">{text}</span>
      <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  ) : (
    <span className="mt-1.5 inline-flex rounded-full bg-surface px-2.5 py-1 text-[12px] font-medium shadow-soft">
      {text}
    </span>
  );
}

/**
 * The agent's purchasing plan for the whole wishlist: what to buy now or by when, what to wait on, where another
 * option is better and what to maybe skip, in its order, with what it sees across items and the month's total.
 */
export function PlanPanel({ className }: { className?: string }) {
  const { plan, items, demo, refreshPlan } = useStore();
  const [showWaiting, setShowWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  if (demo || items.filter((i) => !i.purchase).length === 0) return null;

  const update = (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        refreshPlan();
        toast("Lurk is redoing your plan. This takes up to a minute.");
        window.setTimeout(() => setBusy(false), 45_000);
      }}
      className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-60"
    >
      <RotateCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden="true" />
      {busy ? "Planning…" : "Update plan"}
    </button>
  );

  if (!plan || plan.items.length === 0)
    return (
      <section
        aria-label="Your plan"
        className={cn("rounded-[1.5rem] bg-surface p-4 shadow-soft sm:p-5", className)}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Lurk is working out your plan: what to buy first, what to wait on.
          </p>
          {update}
        </div>
      </section>
    );

  const groups = ORDER.map((d) => ({ d, rows: plan.items.filter((i) => i.decision === d) })).filter(
    (g) => g.rows.length,
  );
  const m = plan.money;
  const nameOf = (id: string) => plan.items.find((i) => i.missionId === id)?.title ?? "";

  return (
    <section
      aria-labelledby="plan-title"
      className={cn("rounded-[1.5rem] bg-surface p-4 shadow-soft sm:p-5", className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <h2 id="plan-title" className="text-[13px] font-semibold text-brand">
          Your plan
        </h2>
        {update}
      </div>
      {plan.headline ? (
        <p className="mt-1 text-[17px] font-semibold leading-snug">{plan.headline}</p>
      ) : null}
      <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">
        {m.plannedCount === 0
          ? "Nothing to buy this month yet."
          : `To buy this month: ${m.plannedCount} ${m.plannedCount === 1 ? "item" : "items"} · ${formatPrice(m.plannedThisMonth)}${m.unknownPrices ? ` + ${m.unknownPrices} without a price` : ""}`}
        {m.budget != null ? (
          <span className={cn(m.plannedThisMonth > m.budget && "font-medium text-destructive")}>
            {" "}
            of your {formatPrice(m.budget)} budget
          </span>
        ) : (
          <>
            {" · "}
            <Link to="/profile" className="font-medium text-brand hover:underline">
              Set a monthly budget
            </Link>
          </>
        )}
      </p>

      <ol className="mt-4 space-y-4">
        {groups.map(({ d, rows }) =>
          d === "wait" && !showWaiting && groups.length > 1 ? (
            <li key={d}>
              <button
                type="button"
                onClick={() => setShowWaiting(true)}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground"
              >
                <ChevronDown className="size-4" aria-hidden="true" />
                {rows.length} {rows.length === 1 ? "item" : "items"} Lurk is watching for you
              </button>
            </li>
          ) : (
            <li key={d}>
              <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                {DECISION[d].label}
              </p>
              <ul className="mt-1.5 space-y-2.5">
                {rows.map((r) => (
                  <li key={r.missionId} className="flex gap-3">
                    <span
                      className={cn(
                        "mt-0.5 h-fit shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                        DECISION[d].tone,
                      )}
                    >
                      {d === "buy_by" && r.buyBy ? day(r.buyBy) : `#${r.rank}`}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link
                        to="/wishlist/$id"
                        params={{ id: r.missionId }}
                        className="block truncate text-[14px] font-semibold hover:underline"
                      >
                        {r.title}
                      </Link>
                      <p className="text-[13px] text-muted-foreground">{r.reason}</p>
                      <PlanOption item={r} />
                    </div>
                  </li>
                ))}
              </ul>
            </li>
          ),
        )}
      </ol>

      {plan.insights.length ? (
        <ul className="mt-4 space-y-1.5 border-t border-border/60 pt-3">
          {plan.insights.map((s) => (
            <li key={s.text} className="flex gap-2 text-[13px]">
              <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden="true" />
              <span>
                {s.text}
                <span className="text-muted-foreground">
                  {" "}
                  (
                  {s.missionIds
                    .map(nameOf)
                    .filter(Boolean)
                    .map((t) => t.slice(0, 28))
                    .join(", ")}
                  )
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
