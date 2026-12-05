import type { WishlistItem } from "@/lib/demo-data";
import { statusLabel } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

/** One quiet status per item: a small dot and a few words, never a row of badges. */
export function StatusLine({ item, className }: { item: WishlistItem; className?: string }) {
  if (item.search?.state === "searching") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 text-[13px] font-medium text-brand",
          className,
        )}
      >
        <span className="relative flex size-1.5 shrink-0" aria-hidden="true">
          <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60" />
          <span className="relative size-1.5 rounded-full bg-current" />
        </span>
        <span className="truncate">Searching stores…</span>
      </span>
    );
  }
  const tone =
    item.status === "deal"
      ? "text-success"
      : item.status === "deadline" || item.status === "alternative"
        ? "text-brand"
        : "text-muted-foreground";
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium", tone, className)}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      <span className="truncate">{statusLabel(item)}</span>
    </span>
  );
}
