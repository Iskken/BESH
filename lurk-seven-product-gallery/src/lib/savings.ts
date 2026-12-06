import type { Purchase } from "./demo-data";
import { formatPrice } from "./wishlist";

/** Savings in one currency: what the bought items cost when they were saved, against what the user paid. */
export interface SavingsTotal {
  currency: string;
  /** Sum of the prices recorded when the items were saved (the bar's baseline). */
  atSavedPrices: number;
  paid: number;
  /** atSavedPrices − paid; negative when the user paid more overall. */
  saved: number;
  /** saved / atSavedPrices × 100, from the same totals. */
  percent: number;
  purchases: number;
}

/**
 * Totals per currency (never mixed). Only purchases with a comparable saved price count: both amounts are the
 * item's own price without delivery, in the same currency. One purchase per item (the latest confirmation).
 */
export function savingsTotals(purchases: Purchase[]): SavingsTotal[] {
  const latest = new Map<string, Purchase>();
  for (const p of purchases) {
    const cur = latest.get(p.id);
    if (!cur || p.at >= cur.at) latest.set(p.id, p);
  }
  const by = new Map<string, SavingsTotal>();
  for (const p of latest.values()) {
    if (p.priceWhenSaved == null || p.priceWhenSaved <= 0 || !p.currency) continue;
    const t = by.get(p.currency) ?? {
      currency: p.currency,
      atSavedPrices: 0,
      paid: 0,
      saved: 0,
      percent: 0,
      purchases: 0,
    };
    t.atSavedPrices += p.priceWhenSaved;
    t.paid += p.paid;
    t.purchases += 1;
    by.set(p.currency, t);
  }
  return [...by.values()]
    .map((t) => ({
      ...t,
      saved: t.atSavedPrices - t.paid,
      percent: ((t.atSavedPrices - t.paid) / t.atSavedPrices) * 100,
    }))
    .sort((a, b) => b.purchases - a.purchases || a.currency.localeCompare(b.currency));
}

/** The bar's two segments as shares of the baseline, kept within 0–1 even when the user paid more. */
export function barShares(t: SavingsTotal): { paid: number; saved: number } {
  if (t.atSavedPrices <= 0) return { paid: 0, saved: 0 };
  const saved = Math.min(1, Math.max(0, t.saved / t.atSavedPrices));
  return { paid: 1 - saved, saved };
}

export function formatPercent(n: number): string {
  return `${(Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, "")}%`;
}

/** The short confirmation after a purchase is confirmed or edited. */
export function purchaseMessage(
  name: string,
  priceWhenSaved: number | null,
  paid: number,
  currency: string,
): string {
  if (priceWhenSaved == null || priceWhenSaved <= 0)
    return `Marked ${name} as bought. There's no saved price to compare, so it isn't counted in your savings.`;
  const diff = priceWhenSaved - paid;
  if (diff > 0) return `You saved ${formatPrice(diff, currency)} on ${name}.`;
  if (diff < 0)
    return `You paid ${formatPrice(-diff, currency)} more than the saved price for ${name}.`;
  return `Marked ${name} as bought, at the price you saved it at.`;
}
