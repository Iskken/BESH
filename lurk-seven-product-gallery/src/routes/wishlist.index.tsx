import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/lurk/AppShell";
import { NoteDialog } from "@/components/lurk/NoteDialog";
import { ProductCard } from "@/components/lurk/ProductCard";
import { TelegramNudge } from "@/components/lurk/TelegramNudge";
import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { useStore } from "@/lib/store";
import {
  FILTERS,
  FILTER_LABELS,
  filterItems,
  formatPrice,
  isFilter,
  totals,
  type Filter,
} from "@/lib/wishlist";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/wishlist/")({
  validateSearch: (search: Record<string, unknown>): { filter?: Filter } => {
    const filter = search["filter"];
    return isFilter(filter) && filter !== "all" ? { filter } : {};
  },
  head: () => ({
    meta: [
      { title: "Your wishlist — Lurk" },
      { name: "description", content: "Everything you love, in one place." },
      { property: "og:title", content: "Your wishlist — Lurk" },
      { property: "og:description", content: "Everything you love, in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Wishlist,
});

function Wishlist() {
  const { items, updateItem, removeItem, moveItem, moveToSection, addItem, openAdd } = useStore();
  const [overTab, setOverTab] = useState<string | null>(null);
  const filter = Route.useSearch().filter ?? "all";
  const [editing, setEditing] = useState<WishlistItem | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const dragPreview = useRef<HTMLElement | null>(null);
  useEffect(() => () => dragPreview.current?.remove(), []);

  function finishDrag() {
    dragPreview.current?.remove();
    dragPreview.current = null;
    setDragId(null);
    setOverTab(null);
  }

  const visible = filterItems(items, filter);
  const { value, savings } = totals(items);
  const reorderable = filter === "all";
  function remove(item: WishlistItem) {
    const index = items.findIndex((i) => i.id === item.id);
    removeItem(item.id);
    toast(`Removed ${item.name}.`, {
      action: {
        label: "Undo",
        onClick: () => {
          addItem(item);
          moveItem(item.id, index);
        },
      },
    });
  }

  return (
    <AppShell>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-4xl font-extrabold tracking-[-0.035em] sm:text-6xl">
            Your wishlist.
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">Everything you love, in one place.</p>
        </div>
        {items.length > 0 ? (
          <p className="text-sm text-muted-foreground sm:pb-1 sm:text-right">
            <span className="tabular-nums">
              {items.length} {items.length === 1 ? "item" : "items"} · {formatPrice(value)}
            </span>
            {savings > 0 ? (
              <span className="block font-medium tabular-nums text-success">
                {formatPrice(savings)} in savings found
              </span>
            ) : null}
          </p>
        ) : null}
      </header>
      <TelegramNudge />

      <nav
        aria-label="Filter wishlist"
        className="no-scrollbar -mx-5 mt-8 overflow-x-auto px-5 pb-1"
      >
        <div className="inline-flex rounded-full bg-secondary p-1">
          {FILTERS.map((id) => (
            <Link
              key={id}
              onDragOver={(e) => {
                if (dragId && id !== "all") {
                  e.preventDefault();
                  setOverTab(id);
                }
              }}
              onDragLeave={() => setOverTab((t) => (t === id ? null : t))}
              onDrop={(e) => {
                e.preventDefault();
                setOverTab(null);
                if (dragId && id !== "all") {
                  const moved = items.find((i) => i.id === dragId);
                  moveToSection(dragId, id);
                  if (moved) toast(`Moved ${moved.name} to ${FILTER_LABELS[id]}.`);
                }
                finishDrag();
              }}
              to="/wishlist"
              search={id === "all" ? {} : { filter: id }}
              replace
              resetScroll={false}
              aria-current={filter === id ? "true" : undefined}
              className={cn(
                "whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200",
                filter === id
                  ? "bg-surface text-foreground shadow-soft"
                  : "text-muted-foreground hover:text-foreground",
                dragId && id !== "all" && "ring-1 ring-brand/40",
                overTab === id && "bg-brand-soft text-brand ring-2 ring-brand",
              )}
            >
              {FILTER_LABELS[id]}
            </Link>
          ))}
        </div>
      </nav>

      {visible.length > 0 ? (
        <ul className="mt-6 grid auto-rows-fr grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {visible.map((item) => {
            const index = items.findIndex((i) => i.id === item.id);
            return (
              <li
                key={item.id}
                draggable
                onDragStart={(e) => {
                  setDragId(item.id);
                  e.dataTransfer.effectAllowed = "move";
                  // Drag the product thumbnail, never the browser's link/URL preview.
                  e.dataTransfer.clearData();
                  e.dataTransfer.setData("text/plain", item.id);
                  dragPreview.current?.remove();
                  const image = e.currentTarget.querySelector("a > div");
                  if (image instanceof HTMLElement) {
                    const preview = image.cloneNode(true) as HTMLElement;
                    preview.className = "overflow-hidden rounded-2xl bg-secondary";
                    preview.setAttribute("aria-hidden", "true");
                    Object.assign(preview.style, {
                      position: "fixed",
                      left: "-1000px",
                      top: "0",
                      width: "88px",
                      height: "88px",
                      pointerEvents: "none",
                      border: "3px solid white",
                      boxSizing: "border-box",
                      boxShadow: "0 8px 20px rgb(0 0 0 / 0.18)",
                    });
                    document.body.appendChild(preview);
                    dragPreview.current = preview;
                    e.dataTransfer.setDragImage(preview, 44, 44);
                  }
                }}
                onDragOver={(e) => {
                  if (reorderable && dragId && dragId !== item.id) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (reorderable && dragId && dragId !== item.id) moveItem(dragId, index);
                  finishDrag();
                }}
                onDragEnd={finishDrag}
                className={cn(
                  "min-w-0 transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
                  dragId === item.id && "scale-[0.97] opacity-40",
                )}
              >
                <ProductCard
                  item={item}
                  canMoveUp={reorderable && index > 0}
                  canMoveDown={reorderable && index < items.length - 1}
                  onMove={(direction) => moveItem(item.id, index + direction)}
                  onEditNote={() => setEditing(item)}
                  onMoveTo={(section) => {
                    moveToSection(item.id, section);
                    toast(`Moved ${item.name} to ${FILTER_LABELS[section]}.`);
                  }}
                  onRemove={() => remove(item)}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-6 rounded-[2rem] bg-surface px-6 py-16 text-center shadow-soft">
          <h2 className="text-2xl font-bold tracking-tight">
            {items.length === 0 ? "Nothing saved yet." : "Nothing here right now."}
          </h2>
          <p className="mx-auto mt-2 max-w-sm text-muted-foreground">
            {items.length === 0
              ? "See something you like? Save it from anywhere."
              : `No items under ${FILTER_LABELS[filter]}. Everything else is still in All.`}
          </p>
          {items.length === 0 ? (
            <Button variant="brand" size="lg" className="mt-6" onClick={() => openAdd()}>
              <Plus />
              Add item
            </Button>
          ) : (
            <Button asChild variant="secondary" className="mt-6">
              <Link to="/wishlist">Show all</Link>
            </Button>
          )}
        </div>
      )}

      {reorderable && visible.length > 1 ? (
        <p className="mt-6 text-center text-[13px] text-muted-foreground">
          The order is yours. Drag a card onto a section above (Priority, Good deals, For later,
          Upcoming) to move it there, or use the ••• menu.
        </p>
      ) : null}

      <NoteDialog
        item={editing}
        onClose={() => setEditing(null)}
        onSave={(note) => {
          if (editing) updateItem(editing.id, { note });
          setEditing(null);
          toast.success("Note saved.");
        }}
      />
    </AppShell>
  );
}
