import { cn } from "@/lib/utils";

/** Marks example content so it is never mistaken for live prices or monitoring. */
export function DemoBadge({ className, label = "Demo data" }: { className?: string; label?: string }) {
  return (
    <span
      title="Example products and prices. Live price tracking isn't connected yet."
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-[12px] font-medium text-muted-foreground",
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-muted-foreground/60" aria-hidden="true" />
      {label}
    </span>
  );
}
