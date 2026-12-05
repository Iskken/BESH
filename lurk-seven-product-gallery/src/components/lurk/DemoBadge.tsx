import { cn } from "@/lib/utils";

/** Says where the data comes from: live from the Lurk app, with simulated price history flagged. */
export function DemoBadge({ className, label = "Live data" }: { className?: string; label?: string }) {
  return (
    <span
      title="Wishlist, priorities and agent come live from the Lurk app. Price history for demo items is simulated."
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
