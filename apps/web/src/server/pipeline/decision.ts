import { isComplete, percentBelow, type Money, type RecommendationType } from "@lurk/shared";
import type { Classified } from "./match";

/** Thresholds (architecture §6.4). Unit-tested. */
export const SUBSTITUTE_MIN_PERCENT_BELOW = 20;
export const COOL_OFF_DAYS = 7;

export interface DecisionInput {
  blockingQuestion: boolean;
  intentType: string;
  urgency: string;
  mode: "exact" | "flexible" | "unclear";
  priceConcern: string;
  userNotInterested: boolean;
  mergedByAcceptedInsight: { insightId: string; offerId: string | null } | null;
  alternativesOptIn: boolean;
  originalPrice: Money | null;
  exact: Classified[];
  /** Alternatives in ranked order (best first). */
  alternatives: Classified[];
  now?: Date;
}

export interface Decision {
  type: RecommendationType;
  row: number;
  primaryOfferId: string | null;
  coolOffUntil: string | null;
  reason: string;
}

/** Decision table, evaluated top to bottom; first match wins. */
export function decide(d: DecisionInput): Decision {
  const now = d.now ?? new Date();
  if (d.blockingQuestion) {
    return { type: "clarify", row: 1, primaryOfferId: null, coolOffUntil: null, reason: "An open question blocks the evaluation." };
  }
  if (d.intentType === "exploratory" && d.urgency === "none") {
    const until = new Date(now.getTime() + COOL_OFF_DAYS * 24 * 3600 * 1000).toISOString();
    return { type: "wait", row: 2, primaryOfferId: null, coolOffUntil: until, reason: "Exploratory interest with no urgency: cool-off." };
  }
  if (d.userNotInterested) {
    return { type: "skip", row: 3, primaryOfferId: null, coolOffUntil: null, reason: "You said you're no longer interested." };
  }
  if (d.mergedByAcceptedInsight) {
    return { type: "consolidate", row: 4, primaryOfferId: d.mergedByAcceptedInsight.offerId, coolOffUntil: null, reason: "Merged into an accepted cross-mission plan." };
  }
  const priceSensitive = d.priceConcern === "some" || d.priceConcern === "strong";
  if (d.originalPrice && d.mode !== "exact" && (priceSensitive || d.alternativesOptIn)) {
    const sub = d.alternatives.find((c) => {
      if (c.fit !== "verified") return false;
      const pct = percentBelow(c.offer.total, d.originalPrice!);
      return pct != null && pct >= SUBSTITUTE_MIN_PERCENT_BELOW;
    });
    if (sub) {
      return { type: "substitute", row: 5, primaryOfferId: sub.offer.id, coolOffUntil: null, reason: "A suitable alternative is meaningfully cheaper." };
    }
  }
  if (d.originalPrice) {
    const buy = d.exact
      // A likely (unconfirmed) match is never recommended as "the same product".
      .filter((c) => c.fit === "verified" && c.matchConfidence !== "model_variant" && c.offer.inStock === true && isComplete(c.offer.total) && c.offer.total.known.amount <= d.originalPrice!.amount)
      .sort((a, b) => a.offer.total.known.amount - b.offer.total.known.amount)[0];
    if (buy) {
      return { type: "buy", row: 6, primaryOfferId: buy.offer.id, coolOffUntil: null, reason: "The same product is available at or below the price you saw." };
    }
  }
  return { type: "wait", row: 7, primaryOfferId: null, coolOffUntil: null, reason: "Nothing clearly better yet; keep monitoring." };
}

/**
 * A clarifying question blocks evaluation only when the intent is unclear, or for a gift
 * without a known deadline (spec §8.1: ask only if the answer changes the recommendation).
 */
export function isBlockingQuestion(intent: { clarifyingQuestion: string | null; mode: string; intentType: string; deadline: string | null }): boolean {
  if (!intent.clarifyingQuestion) return false;
  return intent.mode === "unclear" || (intent.intentType === "gift" && !intent.deadline);
}
