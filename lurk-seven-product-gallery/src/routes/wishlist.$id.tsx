import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Sparkles, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/lurk/AppShell";
import { PriceChart } from "@/components/lurk/PriceChart";
import { ProductImage } from "@/components/lurk/ProductImage";
import {
  SearchOutcomeNote,
  SearchProgress,
  SearchRebuilding,
  OffersLoading,
  AlternativesLoading,
} from "@/components/lurk/SearchProgress";
import { StatusLine } from "@/components/lurk/StatusLine";
import { eyebrow, field } from "@/components/lurk/ui";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/store";
import { formatPrice, savingsOf, siteOf } from "@/lib/wishlist";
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
  const { items, updateItem, replaceItem, research } = useStore();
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
  const rebuilt = useRef(false);
  useEffect(() => {
    if (needsRebuild && !rebuilt.current) {
      rebuilt.current = true;
      research(id, false);
    }
  }, [needsRebuild, id, research]);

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
  const best = item.offers[0];
  const searching = item.search?.state === "searching";

  return (
    <AppShell>
      <Link
        to="/wishlist"
        className="inline-flex items-center gap-1.5 rounded-full text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Wishlist
      </Link>

      <div className="mt-5 grid gap-8 md:grid-cols-2 md:gap-12">
        <div className="md:sticky md:top-28 md:self-start">
          <ProductImage
            src={photos[shot] ?? item.image}
            alt={item.name}
            priority
            className="rounded-[2rem] shadow-soft"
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
        </div>

        <div>
          {item.brand ? <p className="text-sm text-muted-foreground">{item.brand}</p> : null}
          {item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline"
            >
              Saved from {siteOf(item.url)}
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          ) : null}
          <h1 className="mt-1 text-balance text-4xl font-extrabold leading-[1.05] tracking-[-0.03em] sm:text-5xl">
            {item.name}
          </h1>

          <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
            <span className="text-4xl font-bold tracking-tight">
              {item.price > 0 ? formatPrice(item.price) : "No price yet"}
            </span>
            {saving > 0 ? (
              <>
                <span className="text-lg text-muted-foreground line-through">
                  <span className="sr-only">was </span>
                  {formatPrice(item.savedPrice)}
                </span>
                <span className="font-semibold text-success">{formatPrice(saving)} less</span>
              </>
            ) : null}
          </div>
          <StatusLine item={item} className="mt-3 flex text-sm" />

          <div className="mt-7">
            <label htmlFor="note" className={eyebrow}>
              Your note
            </label>
            <textarea
              id="note"
              rows={2}
              value={item.note}
              onChange={(e) => updateItem(item.id, { note: e.target.value })}
              placeholder="A gift for someone, something I need, or just something I love..."
              className={cn(field, "mt-2 bg-surface shadow-soft")}
            />
          </div>

          <dl className="mt-4 overflow-hidden rounded-[1.5rem] bg-surface shadow-soft">
            <div className="flex items-center justify-between gap-4 border-b px-4 py-3.5">
              <dt className="text-[15px]">Suggested timing</dt>
              <dd className="text-right text-[15px] font-medium text-muted-foreground">
                {item.timing}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 border-b px-4 py-2">
              <dt>
                <label htmlFor="target" className="text-[15px]">
                  Target price
                </label>
              </dt>
              <dd className="flex items-center gap-1 text-muted-foreground">
                Ft
                <input
                  id="target"
                  inputMode="decimal"
                  placeholder="Optional"
                  value={item.targetPrice ?? ""}
                  onChange={(e) => {
                    const { targetPrice: _drop, ...rest } = item;
                    const n = Number(e.target.value);
                    if (e.target.value.trim() === "") replaceItem(rest);
                    else if (Number.isFinite(n) && n >= 0) updateItem(item.id, { targetPrice: n });
                  }}
                  className="h-10 w-24 rounded-xl bg-secondary/70 px-3 text-right text-[15px] text-foreground tabular-nums placeholder:text-muted-foreground"
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 border-b px-4 py-2">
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
            <div className="flex items-center justify-between gap-4 px-4 py-2">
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

          <div className="mt-6 flex flex-wrap gap-3">
            {item.url ? (
              <Button asChild size="lg" variant={best ? "secondary" : "brand"} className="flex-1">
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  Open on {siteOf(item.url)}
                </a>
              </Button>
            ) : null}
            {best ? (
              <Button asChild size="lg" variant="brand" className="flex-1">
                <a href="#offers">View best offer</a>
              </Button>
            ) : null}
            <Button
              size="lg"
              variant="secondary"
              className="flex-1"
              onClick={() => {
                if (item.status === "later") {
                  updateItem(item.id, { status: item.deadline ? "deadline" : "saved" });
                }
                toast("No rush. I'll keep watching.");
              }}
            >
              Keep watching
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-14 grid gap-4 md:grid-cols-2">
        {searching ? (
          <SearchProgress search={item.search!} className="md:col-span-2" />
        ) : (
          <section className="rounded-[2rem] bg-brand-soft p-7 md:col-span-2">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-brand">
              <Sparkles className="size-4" aria-hidden="true" />
              My take
            </h2>
            <p className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
              {item.recommendation.title}
            </p>
            <p className="mt-2 max-w-2xl text-foreground/75">{item.recommendation.reasoning}</p>
          </section>
        )}

        {!searching && needsRebuild ? <SearchRebuilding className="md:col-span-2" /> : null}
        {!searching && !needsRebuild && item.search ? (
          <SearchOutcomeNote
            search={item.search}
            hasResults={hasResults}
            onRetry={() => research(item.id, true)}
            className="md:col-span-2"
          />
        ) : null}

        {/* While searching, each section shows its own loading state until its results arrive. */}
        {searching && item.offers.length <= 1 ? <OffersLoading /> : null}
        {item.offers.length > 0 && !(searching && item.offers.length <= 1) ? (
          <section id="offers" className="scroll-mt-28 rounded-[2rem] bg-surface p-7 shadow-soft">
            <h2 className="text-xl font-bold tracking-tight">Best offers</h2>
            <ul className="mt-4">
              {item.offers.map((offer, i) => (
                <li
                  key={offer.retailer}
                  className="flex items-center justify-between gap-4 border-b py-3.5 last:border-b-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-[15px] font-semibold">
                      {offer.retailer}
                      {i === 0 ? (
                        <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">
                          Best
                        </span>
                      ) : null}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {offer.delivery} · {offer.availability}
                    </p>
                  </div>
                  <span className="text-[15px] font-semibold tabular-nums">
                    {formatPrice(offer.price)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[12px] text-muted-foreground">
              Example retailers. Links to shops appear once live offers are connected.
            </p>
          </section>
        ) : null}

        {item.history.length > 1 ? (
          <section className="rounded-[2rem] bg-surface p-7 shadow-soft">
            <h2 className="text-xl font-bold tracking-tight">Price history</h2>
            <div className="mt-6">
              <PriceChart history={item.history} />
            </div>
          </section>
        ) : null}

        {searching && item.alternatives.length === 0 ? (
          <AlternativesLoading className="md:col-span-2" />
        ) : null}
        {item.alternatives.length > 0 ? (
          <section className="rounded-[2rem] bg-surface p-7 shadow-soft md:col-span-2">
            <h2 className="text-xl font-bold tracking-tight">Alternatives</h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {item.alternatives.map((alt) => (
                <li
                  key={alt.name}
                  className="flex items-center gap-4 rounded-3xl bg-secondary/50 p-3"
                >
                  <ProductImage
                    src={alt.image}
                    alt={alt.name}
                    className="size-24 shrink-0 rounded-2xl"
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">{alt.brand}</p>
                    <p className="truncate text-[15px] font-semibold">{alt.name}</p>
                    <p className="text-[15px] tabular-nums">
                      <span className="font-semibold">{formatPrice(alt.price)}</span>{" "}
                      {item.price > alt.price ? (
                        <span className="text-sm font-medium text-success">
                          {formatPrice(item.price - alt.price)} less
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{alt.why}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!searching && item.offers.length === 0 && !item.search ? (
          <p className="rounded-[2rem] bg-surface p-7 text-muted-foreground shadow-soft md:col-span-2">
            Offers, alternatives and price history will show up here once price tracking is
            connected.
          </p>
        ) : null}
      </div>
    </AppShell>
  );
}
