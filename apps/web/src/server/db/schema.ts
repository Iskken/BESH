import { pgTable, text, integer, doublePrecision, boolean, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import type { ProductDetails } from "@lurk/shared";

/** Per-mission tracking settings (WP10). */
export interface TrackConfig {
  /** Notify when an exact match gets at least this much cheaper (default 10). */
  alertDropPercent?: number;
  /** Also track related models (default true). */
  alternatives?: boolean;
  /** Only these supported stores (hosts); null/absent = all supported stores. */
  stores?: string[] | null;
}

/** Tables per architecture §4.2. Extra columns are marked "(added)". */

/** The user every row belongs to when nobody says otherwise (the extension, old rows). */
export const DEFAULT_USER_ID = "usr_default";

/** (agent branch) People using Lurk. Catalog tables (offers, price_observations) stay shared. */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  persona: text("persona"),
  about: text("about"),
  /** Telegram chat this user talks to the bot from (unique when set). */
  telegramChatId: text("telegram_chat_id").unique(),
  /** Telegram @username (lower-case, no @), learned from the bot; used to sign in on the website/extension. */
  telegramUsername: text("telegram_username").unique(),
  /** Archived users are hidden from the app, the bot and the agent's checks; their data is kept. */
  archivedAt: text("archived_at"),
  createdAt: text("created_at").notNull(),
});

const userId = () =>
  text("user_id")
    .notNull()
    .default(DEFAULT_USER_ID)
    .references(() => users.id);

export const captures = pgTable("captures", {
  id: text("id").primaryKey(),
  userId: userId(),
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
  details: jsonb("details").$type<ProductDetails>(),
  extraction: jsonb("extraction").$type<Record<string, string>>().notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdAt: text("created_at").notNull(),
});

export const missions = pgTable("missions", {
  id: text("id").primaryKey(),
  userId: userId(),
  captureId: text("capture_id")
    .notNull()
    .references(() => captures.id),
  state: text("state", { enum: ["active", "needs_input", "paused", "done"] }).notNull(),
  researchStatus: text("research_status", { enum: ["idle", "researching", "ready", "failed"] }).notNull(),
  revision: integer("revision").notNull().default(1),
  intent: jsonb("intent"),
  /** Revision the stored intent was interpreted for (added). */
  intentRevision: integer("intent_revision"),
  priority: integer("priority"),
  resolution: text("resolution", { enum: ["bought", "skipped", "merged", "not_needed"] }),
  paidAmount: integer("paid_amount"),
  /** User opted into seeing alternatives / substitutes (added, decision table row 5). */
  /** (WP10) last time the live search ran for this mission; rediscover skips missions searched < 20 h ago. */
  liveSearchedAt: text("live_searched_at"),
  /** (WP10) false until the user presses "Start tracking" on /test; the daily job skips it until then. */
  tracking: boolean("tracking").notNull().default(true),
  /** (WP10) per-mission tracking settings chosen on /test. null = defaults. */
  trackConfig: jsonb("track_config").$type<TrackConfig>(),
  alternativesOptIn: boolean("alternatives_opt_in").notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const requirements = pgTable(
  "requirements",
  {
    id: text("id").primaryKey(),
    missionId: text("mission_id")
      .notNull()
      .references(() => missions.id),
    key: text("key").notNull(),
    value: text("value").notNull(),
    hard: boolean("hard").notNull(),
    source: text("source", { enum: ["stated", "inferred", "user_corrected"] }).notNull(),
    confidence: doublePrecision("confidence").notNull(),
  },
  (t) => [index("requirements_mission_idx").on(t.missionId)],
);

export const offers = pgTable("offers", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  brand: text("brand"),
  model: text("model"),
  gtin: text("gtin"),
  category: text("category").notNull(),
  capabilities: jsonb("capabilities").$type<string[]>().notNull(),
  specs: jsonb("specs").$type<Record<string, unknown>>().notNull(),
  retailer: text("retailer").notNull(),
  url: text("url").notNull(),
  condition: text("condition").notNull(),
  source: text("source", { enum: ["manual_snapshot", "simulated", "placeholder", "live", "captured"] }).notNull(),
  /** (added) image and free-text notes from the fixture. */
  imageUrl: text("image_url"),
  notes: text("notes"),
  /** (WP10) canonical store URL for live/captured offers; one offer per store page. */
  canonicalUrl: text("canonical_url"),
  /** (WP10) variant facts from structured data (size, colour, part numbers), used for identity. */
  variant: jsonb("variant").$type<Record<string, unknown>>(),
});

export const priceObservations = pgTable(
  "price_observations",
  {
    id: text("id").primaryKey(),
    offerId: text("offer_id")
      .notNull()
      .references(() => offers.id),
    price: integer("price").notNull(),
    shipping: integer("shipping"),
    inStock: boolean("in_stock"),
    observedAt: text("observed_at").notNull(),
    source: text("source", { enum: ["manual_snapshot", "simulated", "placeholder", "live", "captured"] }).notNull(),
    /** (added) insertion order tiebreaker for "latest". */
    seq: integer("seq").notNull(),
  },
  (t) => [index("obs_offer_idx").on(t.offerId)],
);

export const recommendations = pgTable(
  "recommendations",
  {
    id: text("id").primaryKey(),
    missionId: text("mission_id")
      .notNull()
      .references(() => missions.id),
    missionRevision: integer("mission_revision").notNull(),
    type: text("type", { enum: ["buy", "substitute", "wait", "consolidate", "skip", "clarify"] }).notNull(),
    primaryOfferId: text("primary_offer_id"),
    exactOfferIds: jsonb("exact_offer_ids").$type<string[]>().notNull(),
    alternativeOfferIds: jsonb("alternative_offer_ids").$type<string[]>().notNull(),
    /** (added) short headline from the explanation step. */
    headline: text("headline").notNull().default(""),
    rationale: text("rationale").notNull(),
    assumptions: jsonb("assumptions").$type<string[]>().notNull(),
    /** (added) per-offer ranking output: softFit, trade-offs, unknowns, fit. */
    ranking: jsonb("ranking").$type<Record<string, unknown>>().notNull(),
    /** (added) which LLM fallbacks were used, for the "fallback used" UI state. */
    fallbackUsed: jsonb("fallback_used").$type<string[]>().notNull(),
    coolOffUntil: text("cool_off_until"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("rec_mission_idx").on(t.missionId)],
);

export const insights = pgTable("insights", {
  id: text("id").primaryKey(),
  userId: userId(),
  type: text("type", { enum: ["overlap", "duplicate", "priority", "conflict", "shipping_combo"] }).notNull(),
  missionIds: jsonb("mission_ids").$type<string[]>().notNull(),
  offerId: text("offer_id"),
  rationale: text("rationale").notNull(),
  assumption: text("assumption").notNull(),
  confirmQuestion: text("confirm_question"),
  verified: boolean("verified").notNull(),
  status: text("status", { enum: ["open", "accepted", "dismissed"] }).notNull(),
  /** (added) the user's answer to the confirm question. */
  answer: text("answer", { enum: ["yes", "no"] }),
  createdAt: text("created_at").notNull(),
});

export const feedback = pgTable("feedback", {
  id: text("id").primaryKey(),
  userId: userId(),
  missionId: text("mission_id"),
  recommendationId: text("recommendation_id"),
  insightId: text("insight_id"),
  action: text("action").notNull(),
  payload: jsonb("payload"),
  createdAt: text("created_at").notNull(),
});

export const notifications = pgTable("notifications", {
  id: text("id").primaryKey(),
  userId: userId(),
  /** Optional since the agent branch: memory reminders aren't tied to an item. */
  missionId: text("mission_id"),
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
export const llmCache = pgTable("llm_cache", {
  key: text("key").primaryKey(),
  promptName: text("prompt_name").notNull(),
  promptVersion: text("prompt_version").notNull(),
  model: text("model").notNull(),
  response: jsonb("response").notNull(),
  createdAt: text("created_at").notNull(),
});

/** (added) key/value settings, e.g. the admin Telegram toggle. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/** (WP10) What a mission keeps an eye on: its original page, exact/likely matches, top alternatives. */
export const trackedOffers = pgTable(
  "tracked_offers",
  {
    id: text("id").primaryKey(),
    missionId: text("mission_id")
      .notNull()
      .references(() => missions.id),
    offerId: text("offer_id")
      .notNull()
      .references(() => offers.id),
    role: text("role", { enum: ["original", "exact", "alternative"] }).notNull(),
    /** null for the original page and for alternatives. */
    matchConfidence: text("match_confidence", { enum: ["gtin", "model_variant", "user_confirmed"] }),
    status: text("status", { enum: ["ok", "stale", "broken"] }).notNull().default("ok"),
    lastCheckedAt: text("last_checked_at"),
    nextCheckAt: text("next_check_at").notNull(),
    failCount: integer("fail_count").notNull().default(0),
    lastError: text("last_error"),
    /** Conditional-request validators from the last successful fetch. */
    etag: text("etag"),
    lastModified: text("last_modified"),
    /** Lease while a recheck is fetching this row, so overlapping runs (cron + Recheck now) skip it. */
    claimedUntil: text("claimed_until"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("tracked_mission_offer_idx").on(t.missionId, t.offerId), index("tracked_next_check_idx").on(t.nextCheckAt)],
);

/** (WP10) Store candidates whose own page couldn't be read: shown as unconfirmed Google Shopping prices. */
export const unverifiedOffers = pgTable(
  "unverified_offers",
  {
    id: text("id").primaryKey(),
    missionId: text("mission_id")
      .notNull()
      .references(() => missions.id),
    store: text("store").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    /** Price from the Google Shopping listing, NOT confirmed on the store page. */
    serpPrice: integer("serp_price"),
    reason: text("reason").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("unverified_mission_url_idx").on(t.missionId, t.url)],
);

/** (WP10) SerpApi responses, reused for 24 h per query. */
export const serpCache = pgTable("serp_cache", {
  key: text("key").primaryKey(),
  engine: text("engine").notNull(),
  response: jsonb("response").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

/** (WP10) SerpApi calls per calendar month (YYYY-MM), capped by SERPAPI_MONTHLY_BUDGET. */
export const serpUsage = pgTable("serp_usage", {
  month: text("month").primaryKey(),
  calls: integer("calls").notNull().default(0),
});

/* ───────────────────────── Agent tables (agent branch) ───────────────────────── */

/** The agent's urgency bucket for a wishlist item, inferred from intent (one row per mission). */
export const itemPriorities = pgTable("item_priorities", {
  missionId: text("mission_id")
    .primaryKey()
    .references(() => missions.id),
  /** Same sections as the gallery UI: Priority, Good deals, For later, Upcoming (+ unsorted). */
  bucket: text("bucket", { enum: ["priority", "deals", "later", "upcoming", "unsorted"] }).notNull(),
  reason: text("reason").notNull(),
  /** Deadline read from the comment ("by Dec 20"), ISO date. */
  deadline: text("deadline"),
  setBy: text("set_by", { enum: ["agent", "user"] }).notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Short facts the agent chose to keep about the user. */
export const userMemory = pgTable(
  "user_memory",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    kind: text("kind", { enum: ["fact", "goal", "reminder"] }).notNull(),
    content: text("content").notNull(),
    /** When to remind the user (reminders only), ISO timestamp. */
    remindAt: text("remind_at"),
    missionId: text("mission_id"),
    source: text("source", { enum: ["telegram", "comment", "action", "seed"] }).notNull(),
    status: text("status", { enum: ["active", "done", "forgotten"] }).notNull().default("active"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("memory_status_idx").on(t.status)],
);

/** Learned tastes: key/value with direction and strength, plus the evidence behind them. */
export const userPreferences = pgTable(
  "user_preferences",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    /** e.g. brand, condition, retailer, price_sensitivity, category */
    key: text("key").notNull(),
    value: text("value").notNull(),
    direction: text("direction", { enum: ["likes", "avoids"] }).notNull(),
    /** 0..1 */
    strength: doublePrecision("strength").notNull(),
    evidence: jsonb("evidence").$type<{ at: string; source: string; note: string }[]>().notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("pref_key_value_idx").on(t.key, t.value)],
);

/** Conversation history with the agent (Telegram or web). */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    channel: text("channel", { enum: ["telegram", "web"] }).notNull(),
    role: text("role", { enum: ["user", "agent"] }).notNull(),
    text: text("text").notNull(),
    telegramMessageId: integer("telegram_message_id"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("chat_created_idx").on(t.createdAt)],
);

/** (agent branch) Every Telegram message the bot sent or received, so "clear chat" can delete them on the phone too. */
export const telegramMessages = pgTable(
  "telegram_messages",
  {
    chatId: text("chat_id").notNull(),
    messageId: integer("message_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("tg_chat_idx").on(t.chatId)],
);

/** Website / extension sign-in: one row per signed-in browser or extension (token is the secret). */
export const sessions = pgTable("sessions", {
  token: text("token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  client: text("client").notNull(),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
});

/** One-time sign-in codes sent to the user's Telegram chat. */
export const loginCodes = pgTable("login_codes", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  code: text("code").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
});
