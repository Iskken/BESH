import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Clock,
  ExternalLink,
  MoreHorizontal,
  PencilLine,
  ShoppingBag,
  Star,
  Tag,
  Trash2,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { WishlistItem } from "@/lib/demo-data";
import { siteOf } from "@/lib/wishlist";

import { Price } from "./Price";
import { ProductImage } from "./ProductImage";
import { StatusLine } from "./StatusLine";

interface Props {
  item: WishlistItem;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: -1 | 1) => void;
  onEditNote: () => void;
  onRemove: () => void;
  onMoveTo: (section: "priority" | "deals" | "later" | "upcoming") => void;
  /** Confirm the purchase (or edit what was paid). */
  onPurchase: () => void;
}

const SECTION_ITEMS = [
  { id: "priority", label: "Priority", icon: Star },
  { id: "deals", label: "Good deals", icon: Tag },
  { id: "later", label: "For later", icon: Clock },
  { id: "upcoming", label: "Upcoming", icon: CalendarDays },
] as const;

export function ProductCard({
  item,
  canMoveUp,
  canMoveDown,
  onMove,
  onEditNote,
  onRemove,
  onMoveTo,
  onPurchase,
}: Props) {
  return (
    <article className="group relative h-full min-w-0 rounded-[1.75rem] bg-surface p-2.5 shadow-soft transition-transform duration-300 ease-fluid hover:-translate-y-0.5">
      <Link
        to="/wishlist/$id"
        params={{ id: item.id }}
        draggable={false}
        className="flex h-full flex-col rounded-[1.25rem]"
      >
        <ProductImage src={item.image} alt={item.name} className="rounded-[1.25rem]" />
        <div className="flex flex-1 flex-col px-2 pb-2 pt-3.5">
          <div className="flex items-center gap-1.5">
            {item.priority ? (
              <Star className="size-3.5 shrink-0 fill-brand text-brand" aria-label="Priority" />
            ) : null}
            <h3 className="truncate text-[15px] font-semibold">{item.name}</h3>
          </div>
          {siteOf(item.url) ? (
            <p className="truncate text-[12px] text-muted-foreground">from {siteOf(item.url)}</p>
          ) : null}
          <Price item={item} className="mt-0.5 text-[15px]" />
          {item.note ? (
            <p className="mt-1.5 line-clamp-1 text-[13px] text-muted-foreground">“{item.note}”</p>
          ) : null}
          <StatusLine item={item} className="mt-auto flex pt-2.5" />
        </div>
      </Link>

      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Options for ${item.name}`}
          className="glass absolute right-5 top-5 flex size-9 cursor-pointer items-center justify-center rounded-full text-foreground transition-transform duration-200 ease-fluid active:scale-95"
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="glass glass-strong w-52 rounded-2xl p-1.5">
          <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-[12px] font-semibold text-muted-foreground">
            Move to section
          </DropdownMenuLabel>
          {SECTION_ITEMS.map(({ id, label, icon: Icon }) => (
            <DropdownMenuItem
              key={id}
              className="rounded-xl"
              disabled={item.bucket === id}
              onSelect={() => onMoveTo(id)}
            >
              <Icon />
              {label}
              {item.bucket === id ? (
                <span className="ml-auto text-[11px] text-muted-foreground">here</span>
              ) : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {item.url ? (
            <DropdownMenuItem
              className="rounded-xl"
              onSelect={() => window.open(item.url!, "_blank", "noopener,noreferrer")}
            >
              <ExternalLink />
              Open on {siteOf(item.url)}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem className="rounded-xl" onSelect={onPurchase}>
            <ShoppingBag />
            {item.purchase ? "Edit what I paid" : "Mark as purchased"}
          </DropdownMenuItem>
          <DropdownMenuItem className="rounded-xl" onSelect={onEditNote}>
            <PencilLine />
            Edit note
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="rounded-xl"
            disabled={!canMoveUp}
            onSelect={() => onMove(-1)}
          >
            <ArrowUp />
            Move earlier
          </DropdownMenuItem>
          <DropdownMenuItem
            className="rounded-xl"
            disabled={!canMoveDown}
            onSelect={() => onMove(1)}
          >
            <ArrowDown />
            Move later
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="rounded-xl text-destructive focus:text-destructive"
            onSelect={onRemove}
          >
            <Trash2 />
            Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </article>
  );
}
