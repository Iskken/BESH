import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";
import type { ProductDetails } from "@lurk/shared";

/** Tables per architecture §4.2. Extra columns are marked "(added)". */

export const captures = sqliteTable("captures", {
  id: text("id").primaryKey(),
  url: text("url").notNull(),
  canonicalUrl: text("canonical_url").notNull(),
  title: text("title").notNull(),
  brand: text("brand"),
  model: text("model"),
  gtin: text("gtin"),
  imageUrl: text("image_url"),
  price: integer("price"),
  currency: text("currency"),
  rawComment: text("raw_comment"),
  /** ProductDetails read from the page (added). Untrusted retailer text: display only, never sent to the LLM. */
  details: text("details", { mode: "json" }).$type<ProductDetails>(),
  extraction: text("extraction", { mode: "json" }).$type<Record<string, string>>().notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdAt: text("created_at").notNull(),
});

export const missions = sqliteTable("missions", {
  id: text("id").primaryKey(),
  captureId: text("capture_id")
    .notNull()
    .references(() => captures.id),
  state: text("state", { enum: ["active", "needs_input", "paused", "done"] }).notNull(),
  researchStatus: text("research_status", { enum: ["idle", "researching", "ready", "failed"] }).notNull(),
  revision: integer("revision").notNull().default(1),
  intent: text("intent", { mode: "json" }),
  /** Revision the stored intent was interpreted for (added). */
  intentRevision: integer("intent_revision"),
  priority: integer("priority"),
  resolution: text("resolution", { enum: ["bought", "skipped", "merged", "not_needed"] }),
  paidAmount: integer("paid_amount"),
  /** User opted into seeing alternatives / substitutes (added, decision table row 5). */
  alternativesOptIn: integer("alternatives_opt_in", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const requirements = sqliteTable(
  "requirements",
  {
    id: text("id").primaryKey(),
    missionId: text("mission_id")
      .notNull()
      .references(() => missions.id),
    key: text("key").notNull(),
    value: text("value").notNull(),
    hard: integer("hard", { mode: "boolean" }).notNull(),
    source: text("source", { enum: ["stated", "inferred", "user_corrected"] }).notNull(),
    confidence: real("confidence").notNull(),
  },
  (t) => [index("requirements_mission_idx").on(t.missionId)],
);

export const offers = sqliteTable("offers", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  brand: text("brand"),
  model: text("model"),
  gtin: text("gtin"),
  category: text("category").notNull(),
  capabilities: text("capabilities", { mode: "json" }).$type<string[]>().notNull(),
  specs: text("specs", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  retailer: text("retailer").notNull(),
  url: text("url").notNull(),
  condition: text("condition").notNull(),
  source: text("source", { enum: ["manual_snapshot", "simulated", "placeholder"] }).notNull(),
  /** (added) image and free-text notes from the fixture. */
  imageUrl: text("image_url"),
  notes: text("notes"),
});

export const priceObservations = sqliteTable(
  "price_observations",
  {
    id: text("id").primaryKey(),
    offerId: text("offer_id")
      .notNull()
      .references(() => offers.id),
    price: integer("price").notNull(),
    shipping: integer("shipping"),
    inStock: integer("in_stock", { mode: "boolean" }),
    observedAt: text("observed_at").notNull(),
    source: text("source", { enum: ["manual_snapshot", "simulated", "placeholder"] }).notNull(),
    /** (added) insertion order tiebreaker for "latest". */
    seq: integer("seq").notNull(),
  },
  (t) => [index("obs_offer_idx").on(t.offerId)],
);

export const recommendations = sqliteTable(
  "recommendations",
  {
    id: text("id").primaryKey(),
    missionId: text("mission_id")
      .notNull()
      .references(() => missions.id),
    missionRevision: integer("mission_revision").notNull(),
    type: text("type", { enum: ["buy", "substitute", "wait", "consolidate", "skip", "clarify"] }).notNull(),
    primaryOfferId: text("primary_offer_id"),
    exactOfferIds: text("exact_offer_ids", { mode: "json" }).$type<string[]>().notNull(),
    alternativeOfferIds: text("alternative_offer_ids", { mode: "json" }).$type<string[]>().notNull(),
    /** (added) short headline from the explanation step. */
    headline: text("headline").notNull().default(""),
    rationale: text("rationale").notNull(),
    assumptions: text("assumptions", { mode: "json" }).$type<string[]>().notNull(),
    /** (added) per-offer ranking output: softFit, trade-offs, unknowns, fit. */
    ranking: text("ranking", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
    /** (added) which LLM fallbacks were used, for the "fallback used" UI state. */
    fallbackUsed: text("fallback_used", { mode: "json" }).$type<string[]>().notNull(),
    coolOffUntil: text("cool_off_until"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("rec_mission_idx").on(t.missionId)],
);

export const insights = sqliteTable("insights", {
  id: text("id").primaryKey(),
  type: text("type", { enum: ["overlap", "duplicate", "priority", "conflict", "shipping_combo"] }).notNull(),
  missionIds: text("mission_ids", { mode: "json" }).$type<string[]>().notNull(),
  offerId: text("offer_id"),
  rationale: text("rationale").notNull(),
  assumption: text("assumption").notNull(),
  confirmQuestion: text("confirm_question"),
  verified: integer("verified", { mode: "boolean" }).notNull(),
  status: text("status", { enum: ["open", "accepted", "dismissed"] }).notNull(),
  /** (added) the user's answer to the confirm question. */
  answer: text("answer", { enum: ["yes", "no"] }),
  createdAt: text("created_at").notNull(),
});

export const feedback = sqliteTable("feedback", {
  id: text("id").primaryKey(),
  missionId: text("mission_id"),
  recommendationId: text("recommendation_id"),
  insightId: text("insight_id"),
  action: text("action").notNull(),
  payload: text("payload", { mode: "json" }),
  createdAt: text("created_at").notNull(),
});

export const notifications = sqliteTable("notifications", {
  id: text("id").primaryKey(),
  missionId: text("mission_id").notNull(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  channel: text("channel", { enum: ["in_app", "telegram"] }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  state: text("state", { enum: ["queued", "sent", "failed"] }).notNull(),
  /** (added) offer + price this notification was about, for the ≥10% rule. */
  offerId: text("offer_id"),
  price: integer("price"),
  createdAt: text("created_at").notNull(),
  sentAt: text("sent_at"),
});

/** (added) LLM response cache, architecture §7.3. */
export const llmCache = sqliteTable("llm_cache", {
  key: text("key").primaryKey(),
  promptName: text("prompt_name").notNull(),
  promptVersion: text("prompt_version").notNull(),
  model: text("model").notNull(),
  response: text("response", { mode: "json" }).notNull(),
  createdAt: text("created_at").notNull(),
});

/** (added) key/value settings, e.g. the admin Telegram toggle. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
