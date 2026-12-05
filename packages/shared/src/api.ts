import { z } from "zod";
import type { Money, Total } from "./money";
import type { Intent } from "./intent";
import type { OfferSource } from "./offer";

// ---------- Request bodies (architecture §8) ----------

export const ExtractionSource = z.enum(["json_ld", "og", "microdata", "dom", "document", "manual"]);
export type ExtractionSource = z.infer<typeof ExtractionSource>;

/**
 * Basic facts read from the product page at capture time. Retailer text: untrusted, shown to the user
 * as plain text only, never sent to the LLM.
 */
export const ProductDetails = z.object({
  description: z.string().max(600).nullish(),
  category: z.string().max(200).nullish(),
  sku: z.string().max(100).nullish(),
  color: z.string().max(100).nullish(),
  availability: z.enum(["in_stock", "out_of_stock", "preorder", "limited"]).nullish(),
  rating: z.number().min(0).max(5).nullish(),
  reviewCount: z.number().int().nonnegative().nullish(),
  images: z.array(z.string().url().max(2000)).max(6).optional(),
});
export type ProductDetails = z.infer<typeof ProductDetails>;

export const CaptureInput = z.object({
  url: z.string().url(),
  title: z.string().min(1).max(500),
  brand: z.string().max(200).nullish(),
  model: z.string().max(200).nullish(),
  gtin: z.string().max(64).nullish(),
  imageUrl: z.string().max(2000).nullish(),
  price: z.number().int().nonnegative().nullish(),
  currency: z.string().max(8).nullish(),
  comment: z.string().max(1000).nullish(),
  details: ProductDetails.nullish(),
  extraction: z.record(z.string(), ExtractionSource).default({}),
  idempotencyKey: z.string().min(8).max(200),
});
export type CaptureInput = z.infer<typeof CaptureInput>;

export const RequirementEdit = z.object({
  key: z.string().min(1),
  value: z.string().min(1),
  hard: z.boolean(),
  /** User explicitly confirmed this (inferred) requirement → becomes user_corrected. */
  confirmed: z.boolean().optional(),
});

export const MissionPatch = z.object({
  revision: z.number().int(),
  comment: z.string().max(1000).nullish(),
  requirements: z.array(RequirementEdit).optional(),
  mode: z.enum(["exact", "flexible", "unclear"]).optional(),
});
export type MissionPatch = z.infer<typeof MissionPatch>;

export const MissionActionInput = z.object({
  action: z.enum(["pause", "resume", "recheck", "close"]),
  resolution: z.enum(["bought", "skipped", "merged", "not_needed"]).optional(),
  paidAmount: z.number().int().nonnegative().optional(),
});
export type MissionActionInput = z.infer<typeof MissionActionInput>;

export const MissionFeedbackInput = z.object({
  action: z.enum(["accept_offer", "reject_offer", "answer_question", "not_interested", "opt_in_alternatives", "confirm_same_product"]),
  offerId: z.string().optional(),
  answer: z.string().max(1000).optional(),
  reason: z.string().max(1000).optional(),
});
export type MissionFeedbackInput = z.infer<typeof MissionFeedbackInput>;

export const InsightFeedbackInput = z.object({
  action: z.enum(["accept", "dismiss", "answer"]),
  answer: z.enum(["yes", "no"]).optional(),
});
export type InsightFeedbackInput = z.infer<typeof InsightFeedbackInput>;

export const SimulatePriceInput = z.object({
  offerId: z.string(),
  newPrice: z.number().int().positive(),
});

// ---------- Response views ----------

export type MissionState = "active" | "needs_input" | "paused" | "done";
export type ResearchStatus = "idle" | "researching" | "ready" | "failed";
export type RecommendationType = "buy" | "substitute" | "wait" | "consolidate" | "skip" | "clarify";
export type RequirementSource = "stated" | "inferred" | "user_corrected";
export type Fit = "verified" | "unverified";

export interface OfferView {
  id: string;
  title: string;
  brand: string | null;
  model: string | null;
  category: string;
  capabilities: string[];
  specs: Record<string, unknown>;
  retailer: string;
  url: string;
  condition: string;
  source: OfferSource;
  price: Money;
  shipping: Money | null;
  inStock: boolean | null;
  observedAt: string;
  observationSource: OfferSource;
  total: Total;
  notes: string | null;
}

export type MatchConfidence = "gtin" | "model_variant" | "user_confirmed";

export interface CandidateView extends OfferView {
  exact: boolean;
  /** Live offers: why it's the same product ("model_variant" = likely, awaiting the user's confirmation). */
  matchConfidence?: MatchConfidence | null;
  fit: Fit;
  /** Fails a hard requirement (only exact matches are shown in that state). */
  unsuitable: boolean;
  failedRequirements: string[];
  unverifiedRequirements: string[];
  softFit: number | null;
  tradeoffs: string[];
  unknowns: string[];
}

export interface RequirementView {
  id: string;
  key: string;
  value: string;
  hard: boolean;
  source: RequirementSource;
  confidence: number;
  needsConfirmation: boolean;
}

export interface RecommendationView {
  id: string;
  type: RecommendationType;
  missionRevision: number;
  primaryOfferId: string | null;
  exactOfferIds: string[];
  alternativeOfferIds: string[];
  headline: string;
  rationale: string;
  assumptions: string[];
  coolOffUntil: string | null;
  fallbackUsed: string[];
  createdAt: string;
}

export interface CaptureView {
  id: string;
  url: string;
  title: string;
  brand: string | null;
  model: string | null;
  gtin: string | null;
  imageUrl: string | null;
  price: Money | null;
  details: ProductDetails | null;
  rawComment: string | null;
  createdAt: string;
}

export interface MissionSummary {
  id: string;
  state: MissionState;
  researchStatus: ResearchStatus;
  revision: number;
  resolution: string | null;
  capture: CaptureView;
  goal: string | null;
  recommendationType: RecommendationType | null;
  bestTotal: Total | null;
  hasPlaceholderOffers: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MoneyHeadline {
  planned: Money;
  plannedUnknownCount: number;
  recommended: Total;
  recommendedMissionCount: number;
  onHold: Money;
  onHoldUnknownCount: number;
}

export interface MissionDetail {
  mission: MissionSummary & { intent: Intent | null; alternativesOptIn: boolean };
  capture: CaptureView;
  intent: Intent | null;
  requirements: RequirementView[];
  recommendation: RecommendationView | null;
  exactOffers: CandidateView[];
  alternatives: CandidateView[];
  feedback: { id: string; action: string; payload: unknown; createdAt: string }[];
  /** WP10: store pages this mission keeps checking (live mode). */
  tracking: TrackedView[];
  /** WP10: stores found on Google Shopping whose own page couldn't be read. */
  unverified: UnverifiedView[];
}

export interface TrackedView {
  offerId: string;
  retailer: string;
  title: string;
  url: string;
  role: "original" | "exact" | "alternative";
  matchConfidence: MatchConfidence | null;
  status: "ok" | "stale" | "broken";
  lastCheckedAt: string | null;
  lastError: string | null;
  /** Last price read from the store page (null if never read). */
  price: Money | null;
  shipping: Money | null;
  inStock: boolean | null;
  /** When that price was last seen on the page. */
  observedAt: string | null;
}

export interface UnverifiedView {
  store: string;
  title: string;
  url: string;
  /** From Google Shopping, NOT confirmed on the store page. */
  serpPrice: Money | null;
  reason: string;
}

export type InsightType = "overlap" | "duplicate" | "priority" | "conflict" | "shipping_combo";

export interface InsightView {
  id: string;
  type: InsightType;
  missionIds: string[];
  missionTitles: string[];
  offer: OfferView | null;
  rationale: string;
  assumption: string;
  confirmQuestion: string | null;
  verified: boolean;
  status: "open" | "accepted" | "dismissed";
  answer: "yes" | "no" | null;
  money: ConsolidationMoney | null;
  createdAt: string;
}

export interface ConsolidationMoney {
  label: "Potential saving" | "Alternative cost difference";
  missionsTotal: Total;
  bundleTotal: Total;
  /** Present only when both sides are complete. */
  difference: Money | null;
  missing: string[];
}

export interface NotificationView {
  id: string;
  /** null for agent reminders not tied to a wishlist item. */
  missionId: string | null;
  channel: "in_app" | "telegram";
  title: string;
  body: string;
  state: "queued" | "sent" | "failed";
  createdAt: string;
}
