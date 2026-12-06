import type { WishlistItem } from "@/lib/demo-data";
import { formatPrice, savingsOf } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

export function Price({ item, className }: { item: WishlistItem; className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 tabular-nums", className)}>
      {item.price > 0 ? (
        <span className="font-semibold">{formatPrice(item.price, item.currency)}</span>
      ) : (
        <span className="text-muted-foreground">No price yet</span>
      )}
      {savingsOf(item) > 0 ? (
        <span className="text-[0.85em] text-muted-foreground line-through">
          <span className="sr-only">was </span>
          {formatPrice(item.savedPrice, item.currency)}
        </span>
      ) : null}
    </span>
  );
}
