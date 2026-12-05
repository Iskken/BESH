import type { WishlistItem } from "@/lib/demo-data";
import { statusLabel } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

/** One quiet status per item: a small dot and a few words, never a row of badges. */
export function StatusLine({ item, className }: { item: WishlistItem; className?: string }) {
  const tone =
    item.status === "deal"
      ? "text-success"
      : item.status === "deadline" || item.status === "alternative"
        ? "text-brand"
        : "text-muted-foreground";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium", tone, className)}>
      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      <span className="truncate">{statusLabel(item)}</span>
    </span>
  );
}
