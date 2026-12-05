import { Link } from "@tanstack/react-router";

import type { WishlistItem } from "@/lib/demo-data";
import { cn } from "@/lib/utils";

import { Price } from "./Price";
import { ProductImage } from "./ProductImage";
import { StatusLine } from "./StatusLine";

/** Compact product card for rows on Home and inside Assistant replies. */
export function MiniCard({ item, className }: { item: WishlistItem; className?: string }) {
  return (
    <Link
      to="/wishlist/$id"
      params={{ id: item.id }}
      className={cn(
        "group block w-44 shrink-0 rounded-[1.75rem] bg-surface p-2.5 shadow-soft transition-transform duration-300 ease-fluid hover:-translate-y-0.5",
        className,
      )}
    >
      <ProductImage src={item.image} alt={item.name} className="rounded-[1.25rem]" />
      <div className="px-1.5 pb-1.5 pt-3">
        <p className="truncate text-sm font-semibold">{item.name}</p>
        <Price item={item} className="mt-0.5 text-sm" />
        <StatusLine item={item} className="mt-1.5 flex text-[12px]" />
      </div>
    </Link>
  );
}
