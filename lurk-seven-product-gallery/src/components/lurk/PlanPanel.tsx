import { Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Eye,
  Layers2,
  RotateCw,
  ShoppingBag,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { ProductImage } from "@/components/lurk/ProductImage";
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

/** Keep the agent's wording intact, with its full explanation one tap away. */
function BriefCopy({
  text,
  className,
  prominent = false,
}: {
  text: string;
  className?: string;
  prominent?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const clean = text.trim();
  const sentence = clean.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? clean;
  const brief =
    sentence.length > 130 ? `${sentence.slice(0, 127).replace(/\s+\S*$/, "")}…` : sentence;
  if (!clean) return null;

  return (
    <div className={className}>
      <p
        className={cn(
          "text-[13px] leading-relaxed [overflow-wrap:anywhere]",
          prominent && "text-[17px] font-medium leading-snug tracking-tight",
        )}
      >
        {expanded ? clean : brief}
      </p>
      {brief !== clean ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="mt-1 rounded-sm py-1 text-[12px] font-semibold underline decoration-current/30 underline-offset-4 hover:decoration-current"
        >
          {expanded ? "Less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}

const card = "flex h-[340px] flex-col rounded-[1.5rem] border border-border/60 bg-surface p-5";
const slide = "basis-[88%] pl-3 sm:basis-[320px]";
const insightKinds: Record<string, { label: string; icon: LucideIcon }> = {
  overlap: { label: "Similar items", icon: Layers2 },
  bundle: { label: "Same store", icon: ShoppingBag },
  budget: { label: "Budget", icon: Wallet },
  timing: { label: "Timing", icon: CalendarClock },
  tradeoff: { label: "Priorities", icon: ArrowLeftRight },
};

/** An overview first, then cross-item insights and every recommendation in agent rank order. */
export function PlanPanel({ className }: { className?: string }) {
  const { plan, items, demo, refreshPlan } = useStore();
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [api, setApi] = useState<CarouselApi>();
  const [position, setPosition] = useState({ current: 1, total: 1 });

  useEffect(() => {
    if (!api) return;
    const sync = () =>
      setPosition({ current: api.selectedScrollSnap() + 1, total: api.scrollSnapList().length });
    sync();
    api.on("select", sync);
    api.on("reInit", sync);
    return () => {
      api.off("select", sync);
      api.off("reInit", sync);
    };
  }, [api]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  if (demo || items.filter((i) => !i.purchase).length === 0) return null;

  const update = (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        refreshPlan();
        toast("Lurk is refreshing your next moves. This takes up to a minute.");
        timer.current = setTimeout(() => setBusy(false), 45_000);
      }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full py-2 text-[12px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-60"
    >
      <RotateCw className={cn("size-3.5", busy && "motion-safe:animate-spin")} aria-hidden="true" />
      {busy ? "Updating…" : "Refresh"}
    </button>
  );

  if (!plan || plan.items.length === 0)
    return (
      <section
        aria-label="Your next moves"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface p-5 shadow-soft",
          className,
        )}
      >
        <div className="flex items-center gap-3">
          <span className="rounded-2xl bg-brand-soft p-3 text-brand">
            <Sparkles className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-semibold">Finding your next moves.</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Finding what to buy first.</p>
          </div>
        </div>
        {update}
      </section>
    );

  const ordered = [...plan.items].sort((a, b) => a.rank - b.rank);
  const m = plan.money;
  const money = (value: number) => formatPrice(value, m.currency);
  const overBudget = m.budget != null && m.plannedThisMonth > m.budget;
  const watching = plan.items.filter((item) => item.decision === "wait").length;
  const totalCards = 1 + ordered.length + plan.insights.length;

  return (
    <section aria-labelledby="plan-title" className={cn("min-w-0", className)}>
      <Carousel
        opts={{ align: "start", slidesToScroll: 1 }}
        setApi={setApi}
        aria-label="Your next moves"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-brand" aria-hidden="true" />
            <h2 id="plan-title" className="text-[15px] font-semibold">
              Your next moves
            </h2>
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
              BY LURK
            </span>
          </div>
          <div className="flex items-center gap-4">
            {update}
            <div className="flex gap-1.5">
              <CarouselPrevious className="static size-9 translate-y-0 border-border/70 bg-surface" />
              <CarouselNext className="static size-9 translate-y-0 border-border/70 bg-surface" />
            </div>
          </div>
        </div>

        <CarouselContent className="-ml-3 items-stretch">
          <CarouselItem className={slide} aria-label={`Overview, 1 of ${totalCards}`}>
            <div className={cn(card, "border-transparent bg-foreground text-background")}>
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-widest text-background/65">
                <span>The big picture</span>
                <Sparkles className="size-4" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-[24px] font-semibold leading-tight tracking-tight">
                {m.plannedCount
                  ? `${m.plannedCount} ${m.plannedCount === 1 ? "buy" : "buys"} this month.`
                  : "No rush this month."}
              </h3>
              <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <BriefCopy
                  key={plan.headline}
                  text={plan.headline}
                  className="text-background/70"
                />
              </div>
              <div className="mt-4 border-t border-background/15 pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-background/65">This month</span>
                  <span className="text-xl font-semibold tracking-tight tabular-nums">
                    {money(m.plannedThisMonth)}
                  </span>
                </div>
                {m.budget != null ? (
                  <>
                    <div
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-background/15"
                      aria-hidden="true"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full bg-background/80",
                          overBudget && "bg-destructive",
                        )}
                        style={{
                          width: `${m.budget > 0 ? Math.min(100, Math.max(0, (m.plannedThisMonth / m.budget) * 100)) : m.plannedThisMonth > 0 ? 100 : 0}%`,
                        }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] text-background/75">
                      {overBudget
                        ? `${money(m.plannedThisMonth - m.budget)} over budget`
                        : `${money(m.budget - m.plannedThisMonth)} left`}
                      {" · "}
                      {money(m.budget)} budget
                    </p>
                  </>
                ) : (
                  <Link
                    to="/profile"
                    className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium hover:underline"
                  >
                    Set a monthly budget <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </Link>
                )}
                {m.unknownPrices > 0 ? (
                  <p className="mt-1 text-[11px] text-background/75">
                    + {m.unknownPrices} {m.unknownPrices === 1 ? "item" : "items"} awaiting a price
                  </p>
                ) : null}
              </div>
            </div>
          </CarouselItem>

          {plan.insights.map((insight, index) => {
            const { label, icon: Icon } = insightKinds[insight.kind] ?? {
              label: "Insight",
              icon: Layers2,
            };
            const relatedItems = insight.missionIds.flatMap((id) => {
              const related = plan.items.find((item) => item.missionId === id);
              return related
                ? [{ ...related, image: items.find((item) => item.id === id)?.image ?? null }]
                : [];
            });
            return (
              <CarouselItem
                key={`${insight.kind}-${index}`}
                className={slide}
                aria-label={`${label} insight, ${index + 2} of ${totalCards}`}
              >
                <article className={card}>
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                      <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <h3 className="text-[13px] font-semibold">{label}</h3>
                    <span className="ml-auto text-[11px] text-muted-foreground">Insight</span>
                  </div>
                  <div className="mt-5 min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    <BriefCopy key={insight.text} text={insight.text} prominent />
                  </div>
                  {relatedItems.length > 0 ? (
                    <div className="mt-4 border-t border-border/60 pt-3">
                      <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        Related items
                      </p>
                      <div className="max-h-28 space-y-1 overflow-y-auto overscroll-contain">
                        {relatedItems.map((related) => (
                          <Link
                            key={related.missionId}
                            to="/wishlist/$id"
                            params={{ id: related.missionId }}
                            className="group flex items-center gap-2.5 rounded-xl p-1.5 transition-colors hover:bg-secondary"
                          >
                            <ProductImage
                              src={related.image}
                              alt=""
                              className="size-8 shrink-0 rounded-lg [&_svg]:size-3.5"
                            />
                            <span
                              className="min-w-0 flex-1 truncate text-[12px] font-medium"
                              title={related.title}
                            >
                              {related.title}
                            </span>
                            <ArrowUpRight
                              className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                              aria-hidden="true"
                            />
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </article>
              </CarouselItem>
            );
          })}

          {ordered.map((item, index) => {
            const product = items.find((saved) => saved.id === item.missionId);
            const option =
              item.decision !== "wait" && item.decision !== "drop" ? item.option : null;
            return (
              <CarouselItem
                key={item.missionId}
                className={slide}
                aria-label={`${item.title}, ${plan.insights.length + index + 2} of ${totalCards}`}
              >
                <article className={card}>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[11px] font-semibold",
                        DECISION[item.decision].tone,
                      )}
                    >
                      {DECISION[item.decision].label}
                      {item.decision === "buy_by" && item.buyBy ? ` ${day(item.buyBy)}` : ""}
                    </span>
                    <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                      #{item.rank}
                    </span>
                  </div>
                  <div className="mt-4 min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    <div className="flex items-center gap-3">
                      <ProductImage
                        src={product?.image ?? null}
                        alt=""
                        className="size-14 shrink-0 rounded-2xl"
                      />
                      <h3 className="min-w-0 text-[16px] font-semibold leading-snug tracking-tight">
                        <Link
                          to="/wishlist/$id"
                          params={{ id: item.missionId }}
                          className="line-clamp-2 hover:underline"
                          title={item.title}
                        >
                          {item.title}
                        </Link>
                      </h3>
                    </div>
                    <BriefCopy
                      key={item.reason}
                      text={item.reason}
                      className="mt-3 text-muted-foreground"
                    />
                    {option?.kind === "alternative" ? (
                      <p className="mt-2 text-[12px] font-medium">Try: {option.title}</p>
                    ) : null}
                    {option?.vsSaved != null && option.vsSaved !== 0 ? (
                      <p
                        className={cn(
                          "mt-2 text-[12px] font-medium",
                          option.vsSaved < 0 ? "text-success" : "text-muted-foreground",
                        )}
                      >
                        {money(Math.abs(option.vsSaved))} {option.vsSaved < 0 ? "less" : "more"}{" "}
                        than saved
                      </p>
                    ) : null}
                  </div>
                  <div className="mt-3 border-t border-border/60 pt-3">
                    {option ? (
                      <div className="mb-2 flex items-baseline justify-between gap-2 text-[12px]">
                        <span className="truncate text-muted-foreground" title={option.store}>
                          {option.store}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {option.total != null ? money(option.total) : "Price pending"}
                        </span>
                      </div>
                    ) : null}
                    {option?.url ? (
                      <a
                        href={option.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2.5 text-[12px] font-semibold transition-colors hover:bg-brand-soft hover:text-brand"
                      >
                        {option.kind === "alternative" ? "Explore alternative" : "View offer"}
                        <ArrowUpRight className="size-4" aria-hidden="true" />
                      </a>
                    ) : (
                      <Link
                        to="/wishlist/$id"
                        params={{ id: item.missionId }}
                        className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2.5 text-[12px] font-semibold transition-colors hover:bg-brand-soft hover:text-brand"
                      >
                        {item.decision === "wait" ? "Watching for you" : "View item"}
                        {item.decision === "wait" ? (
                          <Eye className="size-4" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="size-4" aria-hidden="true" />
                        )}
                      </Link>
                    )}
                  </div>
                </article>
              </CarouselItem>
            );
          })}
        </CarouselContent>

        <div className="mt-3 flex items-center justify-between gap-4 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <ArrowRight className="size-3.5" aria-hidden="true" />
            Swipe or use arrows
            {watching > 0 ? (
              <span className="hidden sm:inline">
                {" "}
                · Watching {watching} {watching === 1 ? "item" : "items"}
              </span>
            ) : null}
          </span>
          <div className="flex items-center gap-2.5">
            <div className="h-1 w-16 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
              <div
                className="h-full rounded-full bg-brand motion-safe:transition-[width]"
                style={{ width: `${(position.current / Math.max(1, position.total)) * 100}%` }}
              />
            </div>
            <span className="tabular-nums" aria-live="polite" aria-atomic="true">
              {position.current} / {position.total}
            </span>
          </div>
        </div>
      </Carousel>
    </section>
  );
}
