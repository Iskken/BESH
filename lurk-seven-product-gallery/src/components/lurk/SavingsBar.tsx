import { useStore } from "@/lib/store";
import { barShares, formatPercent, savingsTotals, type SavingsTotal } from "@/lib/savings";
import { formatPrice } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

/**
 * One compact bar on top of the wishlist: what the bought items cost when they were saved (the baseline),
 * split into what the user paid and what they saved. One row per currency; amounts are never mixed.
 */
export function SavingsBar({ className }: { className?: string }) {
  const { purchases } = useStore();
  const totals = savingsTotals(purchases);
  return (
    <section
      aria-label="Your savings"
      className={cn("rounded-[1.5rem] bg-surface px-4 py-3.5 shadow-soft sm:px-5", className)}
    >
      {totals.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Your savings will appear here after you confirm a purchase.
        </p>
      ) : (
        <div className="space-y-3">
          {totals.map((t) => (
            <SavingsRow key={t.currency} t={t} />
          ))}
        </div>
      )}
    </section>
  );
}

function SavingsRow({ t }: { t: SavingsTotal }) {
  const money = (n: number) => formatPrice(n, t.currency);
  const shares = barShares(t);
  const paidMore = t.saved < 0;
  return (
    <div>
      <p className="font-semibold tabular-nums">
        {paidMore
          ? `You paid ${money(-t.saved)} more than the saved prices.`
          : `You’ve saved ${money(t.saved)}`}
      </p>
      <p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
        {money(t.paid)} paid · {money(t.atSavedPrices)} at saved prices
        {paidMore ? "" : ` · ${formatPercent(t.percent)} saved`}
      </p>
      {/* The text above carries the values; the bar is the same numbers drawn. */}
      <div aria-hidden="true" className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-secondary">
        <span className="h-full bg-foreground/25" style={{ width: `${shares.paid * 100}%` }} />
        <span className="h-full bg-success" style={{ width: `${shares.saved * 100}%` }} />
      </div>
    </div>
  );
}
