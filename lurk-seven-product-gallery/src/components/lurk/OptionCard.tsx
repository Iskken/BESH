import { ArrowUpRight } from "lucide-react";

import { OptionCouponPill, type StoreCouponsResult } from "@/components/lurk/CouponBadge";
import { ProductImage } from "@/components/lurk/ProductImage";
import { formatPrice, type ItemOption, type OptionTag } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

const TAGS: Record<OptionTag, { label: string; className: string }> = {
  "best-price": { label: "Best price", className: "bg-success/15 text-success" },
  "lowest-found": { label: "Lowest found", className: "bg-secondary text-foreground/80" },
  "best-match": { label: "Best match", className: "bg-brand-soft text-brand" },
  "same-product": { label: "Same product", className: "bg-secondary text-foreground/80" },
  "same-store": { label: "Same store", className: "bg-secondary text-foreground/80" },
  "out-of-stock": { label: "Out of stock", className: "bg-destructive/10 text-destructive" },
};

/** One option for an item: the whole card opens the store's page (new tab) when there's a link. */
export function OptionCard({
  option,
  coupons,
}: {
  option: ItemOption;
  coupons?: StoreCouponsResult | null | undefined;
}) {
  const body = (
    <>
      <ProductImage src={option.image} alt={option.name} className="size-24 shrink-0 rounded-2xl" />
      <div className="min-w-0 flex-1">
        {option.tags.length ? (
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {option.tags.map((t) => (
              <span
                key={t}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  TAGS[t].className,
                )}
              >
                {TAGS[t].label}
              </span>
            ))}
          </div>
        ) : null}
        <p className="truncate text-sm text-muted-foreground">
          {[option.brand, option.store].filter(Boolean).join(" · ")}
        </p>
        <p className="line-clamp-2 text-[15px] font-semibold leading-snug">{option.name}</p>
        <p className="mt-0.5 text-[15px] tabular-nums">
          <span className="font-semibold">
            {option.price > 0 ? formatPrice(option.price) : "Price not shown"}
          </span>{" "}
          {option.vsSaved != null && option.vsSaved < 0 ? (
            <span className="text-sm font-medium text-success">
              {formatPrice(-option.vsSaved)} less
            </span>
          ) : option.vsSaved != null && option.vsSaved > 0 ? (
            <span className="text-sm text-muted-foreground">
              {formatPrice(option.vsSaved)} more
            </span>
          ) : option.vsSaved === 0 ? (
            <span className="text-sm text-muted-foreground">same price</span>
          ) : null}
        </p>
        <OptionCouponPill result={coupons} />
        <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{option.detail}</p>
      </div>
      {option.url ? (
        <ArrowUpRight
          className="size-4 shrink-0 self-start text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
          aria-hidden="true"
        />
      ) : null}
    </>
  );
  const box = "flex items-center gap-4 rounded-3xl bg-secondary/50 p-3";
  return option.url ? (
    <a
      href={option.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${option.name}${option.store ? ` at ${option.store}` : ""} (opens the store's page)`}
      className={cn(
        box,
        "group transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring",
      )}
    >
      {body}
    </a>
  ) : (
    <div className={box}>{body}</div>
  );
}
