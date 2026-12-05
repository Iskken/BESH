/** Price signals from price_observations. Pure code; the LLM never computes or states prices. */

export interface Obs {
  price: number;
  shipping: number | null;
  observedAt: string;
  seq: number;
}

export interface PriceStats {
  /** Latest observed price (without shipping). */
  current: number;
  /** Lowest/highest price within the window, including the current one. */
  low30: number;
  low60: number;
  high60: number;
  /** Today's price is strictly below every earlier price in the last 60 days. */
  isNew60Low: boolean;
  /** Today's price is strictly below every earlier price in the last 30 days. */
  isNew30Low: boolean;
  /** Days since a price at or below today's was last seen (null = never in the window). */
  lastAtOrBelowDaysAgo: number | null;
  /** Number of observations in the 60-day window. */
  points: number;
}

const DAY = 86_400_000;

export function priceStats(obs: Obs[], nowMs: number): PriceStats | null {
  const window = obs.filter((o) => nowMs - Date.parse(o.observedAt) <= 60 * DAY).sort((a, b) => a.seq - b.seq);
  if (!window.length) return null;
  const latest = window[window.length - 1];
  const earlier = window.slice(0, -1);
  const earlier30 = earlier.filter((o) => nowMs - Date.parse(o.observedAt) <= 30 * DAY);
  const in30 = window.filter((o) => nowMs - Date.parse(o.observedAt) <= 30 * DAY);
  const prices = window.map((o) => o.price);
  const atOrBelow = earlier.filter((o) => o.price <= latest.price);
  const lastHit = atOrBelow[atOrBelow.length - 1];
  return {
    current: latest.price,
    low30: Math.min(...in30.map((o) => o.price)),
    low60: Math.min(...prices),
    high60: Math.max(...prices),
    isNew60Low: earlier.length > 0 && earlier.every((o) => o.price > latest.price),
    isNew30Low: earlier30.length > 0 && earlier30.every((o) => o.price > latest.price),
    lastAtOrBelowDaysAgo: lastHit ? Math.round((nowMs - Date.parse(lastHit.observedAt)) / DAY) : null,
    points: window.length,
  };
}

/** price + shipping, known only when both are known. Unknown is never 0. */
export function totalOf(price: number | null, shipping: number | null): number | null {
  return price == null || shipping == null ? null : price + shipping;
}
