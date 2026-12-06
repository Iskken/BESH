import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/lurk/AppShell";
import {
  MainCouponBanner,
  fetchStoreCoupons,
  storeKeyOf,
  type StoreCouponsResult,
} from "@/components/lurk/CouponBadge";
import { DECISION, PlanOption, day } from "@/components/lurk/PlanPanel";
import { PriceChart } from "@/components/lurk/PriceChart";
import { ProductImage } from "@/components/lurk/ProductImage";
import {
  SearchOutcomeNote,
  SearchRebuilding,
  AlternativesLoading,
} from "@/components/lurk/SearchProgress";
import { StatusLine } from "@/components/lurk/StatusLine";
import { eyebrow, field } from "@/components/lurk/ui";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/store";
import { formatPrice, itemOptions, savingsOf, siteOf } from "@/lib/wishlist";
import { OptionCard } from "@/components/lurk/OptionCard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/wishlist/$id")({
  head: () => ({
    meta: [
      { title: "Saved item — Lurk" },
      { name: "description", content: "Best offer, timing and alternatives for a saved item." },
      { property: "og:title", content: "Saved item — Lurk" },
      {
        property: "og:description",
        content: "Best offer, timing and alternatives for a saved item.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProductDetails,
});

function ProductDetails() {
  const { id } = Route.useParams();
  const { items, updateItem, replaceItem, research, plan } = useStore();
  // This item's place in the agent's purchasing plan.
  const verdict = plan?.items.find((p) => p.missionId === id) ?? null;
  const item = items.find((i) => i.id === id);
  const [shot, setShot] = useState(0);
  // The saved listing is always in `offers`: results are other stores or alternatives.
  const hasResults = !!item && (item.offers.length > 1 || item.alternatives.length > 0);
  // Results were saved but the page was built before they arrived: rebuild it once, by itself.
  const outcome = item?.search?.outcome;
  const needsRebuild =
    item?.search?.state === "ready" &&
    outcome?.status === "found" &&
    outcome.sameStores + outcome.alternatives > 0 &&
    !hasResults;
  // Once only: if the rebuilt page still has nothing to show, say what the search found instead of spinning.
  const [rebuilt, setRebuilt] = useState(false);
  useEffect(() => {
    if (needsRebuild && !rebuilt) {
      setRebuilt(true);
      research(id, false);
    }
  }, [needsRebuild, rebuilt, id, research]);
  const rebuilding = needsRebuild && !rebuilt;

  // Other stores' listings and alternatives, one list; tags (best price, best match…) computed in code.
  const options = useMemo(() => (item ? itemOptions(item) : []), [item]);
  const mainStore = item
    ? (siteOf(item.url) ?? item.offers.find((o) => o.saved)?.retailer ?? item.offers[0]?.retailer ?? null)
    : null;
  const [couponsByStore, setCouponsByStore] = useState<Record<string, StoreCouponsResult>>({});
  const [couponsLoading, setCouponsLoading] = useState(false);
  const lookupSignature = useMemo(() => {
    if (!item) return "";
    const raw = [
      { url: item.url ?? null, store: mainStore, title: item.name, price: item.price },
      ...options.map((o) => ({
        url: o.url,
        store: o.store || siteOf(o.url),
        title: o.name,
        price: o.price,
      })),
    ];
    const seen = new Set<string>();
    const deduped = raw.filter((entry) => {
      const key = storeKeyOf(entry.url, entry.store);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return deduped.length > 0 ? JSON.stringify({ id: item.id, items: deduped }) : "";
  }, [item, mainStore, options]);

  useEffect(() => {
    if (!lookupSignature) {
      setCouponsByStore({});
      setCouponsLoading(false);
      return;
    }
    const { items: payload } = JSON.parse(lookupSignature) as {
      id: string;
      items: Array<{
        url?: string | null;
        store?: string | null;
        title?: string | null;
        price?: number | null;
      }>;
    };
    let cancelled = false;
    setCouponsLoading(true);
    fetchStoreCoupons(payload)
      .then((byStore) => {
        if (!cancelled) setCouponsByStore(byStore);
      })
      .finally(() => {
        if (!cancelled) setCouponsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lookupSignature]);

  if (!item) {
    return (
      <AppShell width="narrow">
        <div className="rounded-[2rem] bg-surface px-6 py-16 text-center shadow-soft">
          <h1 className="text-2xl font-bold tracking-tight">This item isn't on your wishlist.</h1>
          <p className="mt-2 text-muted-foreground">It may have been removed.</p>
          <Button asChild className="mt-6">
            <Link to="/wishlist">Back to wishlist</Link>
          </Button>
        </div>
      </AppShell>
    );
  }

  const saving = savingsOf(item);
  // Only real photos are shown; extra angles appear once the backend provides them.
  const photos = item.image ? [item.image] : [];
  const best = options[0];
  // "Best option" only when something beats the listing they saved; otherwise it's alternatives to compare.
  const beatsSaved = options.some((o) => o.tags.includes("best-price"));
  const searching = item.search?.state === "searching";

  return (
    <AppShell
      width="full"
      mainClassName="max-w-5xl px-6 pt-5 pb-24 sm:px-8 md:px-10 md:pt-24 md:pb-10"
    >
      <Link
        to="/wishlist"
        className="inline-flex items-center gap-1.5 rounded-full text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Wishlist
      </Link>

      <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,min(26rem,46dvh))_minmax(0,1fr)] md:gap-10 lg:gap-14">
        <div className="min-w-0 w-full md:pl-4">
          <ProductImage
            src={photos[shot] ?? item.image}
            alt={item.name}
            priority
            className="mx-auto w-full max-w-[24rem] rounded-3xl shadow-soft md:max-w-none"
          />
          {photos.length > 1 ? (
            <div className="mt-3 flex gap-2">
              {photos.map((src, i) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setShot(i)}
                  aria-label={`Photo ${i + 1}`}
                  aria-pressed={shot === i}
                  className={cn(
                    "size-16 cursor-pointer overflow-hidden rounded-2xl ring-2 ring-transparent",
                    shot === i && "ring-brand",
                  )}
                >
                  <img src={src} alt="" className="size-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
            <span className="text-3xl font-bold tracking-tight sm:text-4xl">
              {item.price > 0 ? formatPrice(item.price, item.currency) : "No price yet"}
            </span>
            {saving > 0 ? (
              <>
                <span className="text-lg text-muted-foreground line-through">
                  <span className="sr-only">was </span>
                  {formatPrice(item.savedPrice, item.currency)}
                </span>
                <span className="font-semibold text-success">
                  {formatPrice(saving, item.currency)} less
                </span>
              </>
            ) : null}
          </div>
          <MainCouponBanner
            result={couponsByStore[storeKeyOf(item.url, mainStore)]}
            loading={couponsLoading}
          />
        </div>

        <div>
          {item.brand ? <p className="text-sm text-muted-foreground">{item.brand}</p> : null}
          <h1 className="mt-1 text-balance text-2xl font-bold leading-snug tracking-tight sm:text-3xl">
            {item.name}
          </h1>
          <StatusLine item={item} className="mt-3 flex text-sm" />

          <div className="mt-3">
            <label htmlFor="note" className={eyebrow}>
              Your note
            </label>
            <textarea
              id="note"
              rows={2}
              value={item.note}
              onChange={(e) => updateItem(item.id, { note: e.target.value })}
              placeholder="A gift for someone, something I need, or just something I love..."
              className={cn(field, "mt-2 bg-surface text-sm shadow-soft")}
            />
          </div>

          <dl className="mt-4 overflow-hidden rounded-[1.5rem] bg-surface shadow-soft">
            <div className="flex items-center justify-between gap-3 border-b px-4 py-2">
              <dt>
                <label htmlFor="deadline" className="text-[15px]">
                  Buy before
                </label>
              </dt>
              <dd>
                <input
                  id="deadline"
                  type="date"
                  value={item.deadline ?? ""}
                  onChange={(e) => {
                    if (e.target.value) {
                      updateItem(item.id, {
                        deadline: e.target.value,
                        status: item.status === "later" ? "later" : "deadline",
                      });
                    } else {
                      const { deadline: _drop, ...rest } = item;
                      replaceItem({
                        ...rest,
                        status: item.status === "deadline" ? "saved" : item.status,
                      });
                    }
                  }}
                  className="h-10 rounded-xl bg-secondary/70 px-3 text-[15px]"
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-2">
              <dt className="text-[15px]">Priority</dt>
              <dd>
                <Button
                  variant={item.priority ? "soft" : "secondary"}
                  size="sm"
                  aria-pressed={item.priority}
                  onClick={() => updateItem(item.id, { priority: !item.priority })}
                >
                  <Star className={cn(item.priority && "fill-current")} />
                  {item.priority ? "Priority" : "Make priority"}
                </Button>
              </dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap gap-2">
            {item.url ? (
              <Button
                asChild
                size="default"
                variant={best ? "secondary" : "brand"}
                className="min-w-0 flex-1 whitespace-normal"
              >
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  Open on {siteOf(item.url)}
                </a>
              </Button>
            ) : null}
            {best ? (
              <Button
                asChild
                size="default"
                variant="brand"
                className="min-w-0 flex-1 whitespace-normal"
              >
                <a href="#options">{beatsSaved ? "See best option" : "See alternatives"}</a>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {verdict ? (
          <section
            aria-label="Lurk's take"
            className="rounded-3xl bg-brand-soft p-4 sm:p-5 md:col-span-2"
          >
            <p className="text-sm font-semibold text-brand">
              Lurk's take · {DECISION[verdict.decision].label}
              {verdict.decision === "buy_by" && verdict.buyBy ? ` ${day(verdict.buyBy)}` : ""}
              <span className="font-normal text-brand/70"> · #{verdict.rank} in your plan</span>
            </p>
            <p className="mt-1.5 text-[15px] text-foreground/85">{verdict.reason}</p>
            <PlanOption item={verdict} />
          </section>
        ) : null}

        {!searching && rebuilding ? <SearchRebuilding className="md:col-span-2" /> : null}
        {!searching && !rebuilding && item.search ? (
          <SearchOutcomeNote
            search={item.search}
            hasResults={hasResults}
            onRetry={() => research(item.id, true)}
            className="md:col-span-2"
          />
        ) : null}

        {item.history.length > 1 ? (
          <section className="rounded-3xl bg-surface p-4 shadow-soft sm:p-5 md:col-span-2">
            <h2 className="text-xl font-bold tracking-tight">Price history</h2>
            <div className="mt-6">
              <PriceChart history={item.history} />
            </div>
          </section>
        ) : null}

        {/* While searching and nothing is found yet, the section shows its own loading state. */}
        {searching && options.length === 0 ? (
          <AlternativesLoading
            startedAt={item.search?.startedAt ?? null}
            className="md:col-span-2"
          />
        ) : null}
        {options.length > 0 ? (
          <section
            id="options"
            className="scroll-mt-24 rounded-3xl bg-surface p-4 shadow-soft sm:p-5 md:col-span-2"
          >
            <h2 className="text-xl font-bold tracking-tight">Alternatives</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {item.savedPrice > 0
                ? `Compared with ${formatPrice(item.savedPrice, item.currency)}${siteOf(item.url) ? ` at ${siteOf(item.url)}` : ""}, where you saved it. `
                : "Other stores selling it, and other products worth comparing. "}
              Prices are read from each store's page{beatsSaved || item.savedPrice <= 0 ? "" : "; nothing is cheaper yet"}.
            </p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {options.map((option) => (
                <li key={option.key}>
                  <OptionCard
                    option={option}
                    coupons={couponsByStore[storeKeyOf(option.url, option.store)] ?? null}
                  />
                </li>
              ))}
            </ul>
            {searching ? (
              <p className="mt-4 inline-flex items-center gap-2 text-sm text-muted-foreground">
                <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden="true" />
                Still looking for more…
              </p>
            ) : null}
          </section>
        ) : null}

        {!searching && item.offers.length === 0 && !item.search ? (
          <p className="rounded-3xl bg-surface p-4 text-muted-foreground shadow-soft sm:p-5 md:col-span-2">
            Offers, alternatives and price history will show up here once price tracking is
            connected.
          </p>
        ) : null}
      </div>
    </AppShell>
  );
}
