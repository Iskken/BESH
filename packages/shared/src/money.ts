/**
 * Money helpers. HUF is stored as integer whole forints. No floats anywhere.
 * A cost that might be unknown is typed `Money | null`. Unknown is never 0.
 */
export type Currency = "HUF";
export interface Money {
  amount: number; // integer whole forints
  currency: Currency;
}

export function huf(amount: number): Money {
  if (!Number.isInteger(amount)) {
    throw new Error(`Money must be integer whole forints, got ${amount}`);
  }
  return { amount, currency: "HUF" };
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return huf(a.amount + b.amount);
}

export function sub(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return huf(a.amount - b.amount);
}

/**
 * Sum the known values only. Unknown (null) values are counted, never treated as 0.
 */
export function sumKnown(items: ReadonlyArray<Money | null | undefined>): {
  total: Money;
  unknownCount: number;
} {
  let total = huf(0);
  let unknownCount = 0;
  for (const m of items) {
    if (m == null) unknownCount += 1;
    else total = add(total, m);
  }
  return { total, unknownCount };
}

/** Hungarian display format: "12 990 Ft". Unknown → "unknown". */
export function format(m: Money | null | undefined): string {
  if (m == null) return "unknown";
  const sign = m.amount < 0 ? "-" : "";
  const digits = String(Math.abs(m.amount));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${grouped} Ft`;
}

/**
 * A total that may be incomplete. `known` is the sum of the known parts;
 * `missing` names the parts that are unknown (e.g. ["shipping"]).
 */
export interface Total {
  known: Money;
  missing: string[];
}

export function isComplete(t: Total): boolean {
  return t.missing.length === 0;
}

/** Delivered total = price + shipping. Unknown shipping stays unknown. */
export function deliveredTotal(price: Money, shipping: Money | null): Total {
  if (shipping == null) return { known: price, missing: ["shipping"] };
  return { known: add(price, shipping), missing: [] };
}

/** "12 990 Ft" or "12 990 Ft + shipping (unknown)". */
export function formatTotal(t: Total): string {
  const base = format(t.known);
  if (t.missing.length === 0) return base;
  return `${base} + ${t.missing.join(" + ")} (unknown)`;
}

/** Sum several totals; missing parts are unioned, never zeroed. */
export function sumTotals(totals: ReadonlyArray<Total>): Total {
  let known = huf(0);
  const missing = new Set<string>();
  for (const t of totals) {
    known = add(known, t.known);
    t.missing.forEach((m) => missing.add(m));
  }
  return { known, missing: [...missing] };
}

/**
 * Percentage (0..100, integer, floored) by which `candidate` is below `baseline`.
 * Returns null when either side is incomplete or the baseline is not positive.
 */
export function percentBelow(candidate: Total, baseline: Money): number | null {
  if (!isComplete(candidate) || baseline.amount <= 0) return null;
  const diff = baseline.amount - candidate.known.amount;
  return Math.floor((diff * 100) / baseline.amount);
}
