import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  Clock,
  MoreHorizontal,
  PencilLine,
  Star,
  StarOff,
  Trash2,
  Undo2,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { WishlistItem } from "@/lib/demo-data";

import { Price } from "./Price";
import { ProductImage } from "./ProductImage";
import { StatusLine } from "./StatusLine";

interface Props {
  item: WishlistItem;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: -1 | 1) => void;
  onTogglePriority: () => void;
  onToggleLater: () => void;
  onEditNote: () => void;
  onRemove: () => void;
}

export function ProductCard({
  item,
  canMoveUp,
  canMoveDown,
  onMove,
  onTogglePriority,
  onToggleLater,
  onEditNote,
  onRemove,
}: Props) {
  return (
    <article className="group relative rounded-[1.75rem] bg-surface p-2.5 shadow-soft transition-transform duration-300 ease-fluid hover:-translate-y-0.5">
      <Link to="/wishlist/$id" params={{ id: item.id }} className="block rounded-[1.25rem]">
        <ProductImage src={item.image} alt={item.name} className="rounded-[1.25rem]" />
        <div className="px-2 pb-2 pt-3.5">
          <div className="flex items-center gap-1.5">
            {item.priority ? (
              <Star className="size-3.5 shrink-0 fill-brand text-brand" aria-label="Priority" />
            ) : null}
            <h3 className="truncate text-[15px] font-semibold">{item.name}</h3>
          </div>
          <Price item={item} className="mt-0.5 text-[15px]" />
          {item.note ? (
            <p className="mt-1.5 line-clamp-1 text-[13px] text-muted-foreground">“{item.note}”</p>
          ) : null}
          <StatusLine item={item} className="mt-2.5 flex" />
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
          <DropdownMenuItem className="rounded-xl" onSelect={onTogglePriority}>
            {item.priority ? <StarOff /> : <Star />}
            {item.priority ? "Remove priority" : "Make priority"}
          </DropdownMenuItem>
          <DropdownMenuItem className="rounded-xl" onSelect={onEditNote}>
            <PencilLine />
            Edit note
          </DropdownMenuItem>
          <DropdownMenuItem className="rounded-xl" onSelect={onToggleLater}>
            {item.status === "later" ? <Undo2 /> : <Clock />}
            {item.status === "later" ? "Bring back" : "Save for later"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="rounded-xl" disabled={!canMoveUp} onSelect={() => onMove(-1)}>
            <ArrowUp />
            Move earlier
          </DropdownMenuItem>
          <DropdownMenuItem className="rounded-xl" disabled={!canMoveDown} onSelect={() => onMove(1)}>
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
