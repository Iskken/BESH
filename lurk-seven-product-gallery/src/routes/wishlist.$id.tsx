import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Star } from "lucide-react";
import { useState } from "react";

import { AppShell } from "@/components/lurk/AppShell";
import { PriceChart } from "@/components/lurk/PriceChart";
import { ProductImage } from "@/components/lurk/ProductImage";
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
  const { items, updateItem, replaceItem } = useStore();
  const item = items.find((i) => i.id === id);
  const [shot, setShot] = useState(0);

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

  return (
    <AppShell width="full" mainClassName="max-w-5xl px-6 pt-5 pb-24 sm:px-8 md:px-10 md:pt-24 md:pb-10">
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
              <Button asChild size="default" variant={best ? "secondary" : "brand"} className="min-w-0 flex-1 whitespace-normal">
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  Open on {siteOf(item.url)}
                </a>
              </Button>
            ) : null}
            {best ? (
              <Button asChild size="default" variant="brand" className="min-w-0 flex-1 whitespace-normal">
                <a href="#offers">View best offer</a>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {item.offers.length > 0 ? (
          <section id="offers" className="scroll-mt-24 rounded-3xl bg-surface p-4 shadow-soft sm:p-5 md:col-span-2">
            <h2 className="text-xl font-bold tracking-tight">Best offers</h2>
            <ul className="mt-3">
              {item.offers.map((offer, i) => (
                <li
                  key={offer.retailer}
                  className="flex items-center justify-between gap-4 border-b py-2.5 last:border-b-0 last:pb-0"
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
          <section className="rounded-3xl bg-surface p-4 sm:p-5 shadow-soft">
            <h2 className="text-xl font-bold tracking-tight">Price history</h2>
            <div className="mt-6">
              <PriceChart history={item.history} />
            </div>
          </section>
        ) : null}

        {item.alternatives.length > 0 ? (
          <section className="rounded-3xl bg-surface p-4 sm:p-5 shadow-soft md:col-span-2">
            <h2 className="text-xl font-bold tracking-tight">Alternatives</h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {item.alternatives.map((alt) => (
                <li key={alt.name} className="flex items-center gap-4 rounded-3xl bg-secondary/50 p-3">
                  <ProductImage src={alt.image} alt={alt.name} className="size-20 shrink-0 rounded-2xl" />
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

        {item.offers.length === 0 ? (
          <p className="rounded-3xl bg-surface p-4 sm:p-5 text-muted-foreground shadow-soft md:col-span-2">
            Offers, alternatives and price history will show up here once price tracking is
            connected.
          </p>
        ) : null}
      </div>
    </AppShell>
  );
}
