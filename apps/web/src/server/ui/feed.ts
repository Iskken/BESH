import { and, eq, inArray } from "drizzle-orm";
import { format, huf } from "@lurk/shared";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { loadContext, cheapestSame, savedOffer, DEFAULT_LANGUAGE, type Bucket, type WishItem } from "../agent/context";
import { loadSearchOutcomes, type SearchOutcome } from "../search/discover";
import { remember } from "../agent/memory";
import { loadAgentProfile, rejectProfileStatement } from "../agent/profile";
import { loadPlan, type AgentPlan } from "../agent/plan";

export const BUCKET_LABELS: Record<Bucket, string> = { priority: "Priority", deals: "Good deals", later: "For later", upcoming: "Upcoming", unsorted: "Unsorted" };

/**
 * Backend for the gallery UI (lurk-seven-product-gallery). Maps live wishlist data to the UI's
 * `WishlistItem` contract. All money is integer HUF computed in code; 0 means "unknown" in the UI.
 * UI-only fields (order, target price, occasion, budget, toggles) live in the settings table.
 */

export type StatusKind = "deal" | "watching" | "deadline" | "later" | "alternative" | "saved" | "bought";

/** A confirmed purchase: the price recorded when the item was saved (item only) against what the user paid. */
export interface UiPurchase {
  id: string;
  name: string;
  /** captures.price: the item's price on the page when it was saved, without delivery; null if none was shown. */
  priceWhenSaved: number | null;
  currency: string | null;
  paid: number;
  at: string;
}

export type NudgeKind = "target" | "cheaper" | "goal" | "recent";
export interface UiGoal {
  id: string;
  name: string;
  cost: number | null;
  currency: string;
}
/** Goals and what the user did with wishlist nudges (settings `ui_savings:<userId>`). */
export interface UiSavings {
  goals: UiGoal[];
  goalPromptSkipped: boolean;
  dismissed: Record<string, NudgeKind[]>;
  snoozed: Record<string, string>;
}
const EMPTY_SAVINGS: UiSavings = { goals: [], goalPromptSkipped: false, dismissed: {}, snoozed: {} };

export interface UiItem {
  id: string;
  name: string;
  brand: string;
  image: string | null;
  url: string | null;
  price: number;
  savedPrice: number;
  note: string;
  status: StatusKind;
  priority: boolean;
  bucket: string;
  deadline?: string;
  occasion?: string;
  targetPrice?: number;
  timing: string;
  recommendation: { title: string; reasoning: string };
  /** The same product at each store (the saved listing included, `saved: true`). */
  offers: {
    retailer: string;
    price: number;
    delivery: string;
    availability: string;
    name: string;
    url: string | null;
    image: string | null;
    inStock: boolean | null;
    saved: boolean;
    /** The item's own price at this store, without delivery, and the delivery cost (null = not shown). */
    itemPrice: number | null;
    shipping: number | null;
    /** Matched as the same model and variant (an exact match from the pipeline, new condition). */
    verified: boolean;
  }[];
  /** Other products, in the agent's ranking order (best match first). */
  alternatives: { name: string; brand: string; image: string | null; price: number; why: string; url: string | null; retailer: string; inStock: boolean | null }[];
  history: number[];
  simulated: boolean;
  /** Whether Lurk is searching the stores for this item right now (from the pipeline's research status). */
  search: UiSearch;
  currency: string;
  savedAt: string;
  /** The price recorded when the item was saved (item only, without delivery), or null. */
  priceWhenSaved: number | null;
  /** Set once the user confirmed buying it. */
  purchase: { paid: number; at: string } | null;
}

export interface UiSearch {
  state: "searching" | "ready" | "failed" | "idle";
  /** When the current search started (ISO), while searching. */
  startedAt: string | null;
  /** The agent has read the user's note (intent) for this search. */
  understood: boolean;
  /** What the last finished search found, or why it failed. */
  outcome: SearchOutcome | null;
}

/** A search that hasn't finished in this long has died with its process: don't spin forever. */
const SEARCH_STALE_MS = 8 * 60 * 1000;

export function searchStatus(m: { researchStatus: string; updatedAt: string; intent: unknown } | undefined, outcome: SearchOutcome | null = null, nowMs = Date.now()): UiSearch {
  if (!m) return { state: "idle", startedAt: null, understood: false, outcome };
  const understood = m.intent != null;
  if (m.researchStatus === "researching") {
    return nowMs - Date.parse(m.updatedAt) < SEARCH_STALE_MS ? { state: "searching", startedAt: m.updatedAt, understood, outcome } : { state: "failed", startedAt: null, understood, outcome };
  }
  return { state: m.researchStatus === "ready" ? "ready" : m.researchStatus === "failed" ? "failed" : "idle", startedAt: null, understood, outcome };
}

export interface UiProfile {
  name: string;
  email: string;
  monthlyBudget: number | null;
  country: string;
  /** Language the assistant replies in. */
  language: string;
  currency: string;
  preferences: string[];
  retailers: string[];
  notifications: { deals: boolean; deadlines: boolean; weekly: boolean };
  /** What the agent learned from chat and actions (read-only in the UI). */
  learned: { text: string; strength: number }[];
  /** What the agent remembers (read-only in the UI). */
  memory: { kind: string; content: string; remindAt: string | null }[];
  telegramConnected: boolean;
  telegramChatId: string | null;
  telegramUsername: string | null;
  telegramBotUsername: string;
  /** What the agent has worked out about the user from what they do (agent/profile.ts); null until built. */
  agentProfile: {
    summary: string;
    traits: { statement: string; area: string; confidence: "high" | "medium" | "low" }[];
    brandsLiked: string[];
    brandsAvoided: string[];
    priceSensitivity: "low" | "medium" | "high" | "unknown";
    upcoming: { what: string; date: string | null }[];
    openQuestion: string | null;
    builtAt: string;
  } | null;
}

type Meta = { targetPrice?: number; occasion?: string; hidden?: boolean };
type Capture = typeof schema.captures.$inferSelect;
type ProfileExtra = Pick<UiProfile, "email" | "country" | "language" | "currency" | "monthlyBudget" | "preferences" | "retailers" | "notifications" | "telegramUsername">;

export const TG_USERNAME_MAP_KEY = "ui_tg_username_map";

export function normalizeTelegramUsername(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^@+/, "");
  if (!cleaned) return null;
  return `@${cleaned.slice(0, 32)}`;
}

const ft = (n: number) => format(huf(n));
const isChat = (url: string) => url.startsWith("lurk://");

async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key)).limit(1);
  try {
    return row ? (JSON.parse(row.value) as T) : fallback;
  } catch {
    return fallback;
  }
}
async function putSetting(key: string, value: unknown) {
  const db = await getDb();
  const v = JSON.stringify(value);
  await db.insert(schema.settings).values({ key, value: v }).onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
}

/** The capture's price, if it is one the savings can compare against (a positive amount with a currency). */
const priceWhenSaved = (c: Capture | undefined) => (c?.price != null && c.price > 0 && c.currency ? c.price : null);

function toUiItem(i: WishItem, meta: Meta, image: string | null, brand: string | null, search: UiSearch, c?: Capture): UiItem {
  const saved = savedOffer(i);
  const best = cheapestSame(i);
  // What they saw where they saved it: the tracked listing, else the price on the page when they saved it.
  const savedPrice = saved?.total ?? saved?.price ?? priceWhenSaved(c) ?? 0;
  const price = best?.total ?? savedPrice;
  const bucket = i.priority?.bucket ?? "unsorted";
  const subs = i.offers.filter((o) => o.kind === "substitute");
  const atLow = i.offers.some((o) => o.kind !== "substitute" && o.stats?.isNew60Low);
  const saving = savedPrice > 0 && price > 0 && price < savedPrice ? savedPrice - price : 0;
  const tracked = i.offers.some((o) => o.stats);

  let status: StatusKind = "saved";
  if (bucket === "later") status = "later";
  else if (i.priority?.deadline) status = "deadline";
  else if (saving > 0) status = "deal";
  else if (subs.length) status = "alternative";
  else if (tracked) status = "watching";

  const stats = (best ?? saved)?.stats;
  const timing = atLow
    ? "Lowest price in 60 days right now"
    : stats
      ? `60-day low was ${ft(stats.low60)}`
      : saved && isChat(saved.url)
        ? "No product picked yet"
        : "Not tracked yet";

  const titles: Record<string, string> = {
    priority: "Needed now.",
    upcoming: "Mind the date.",
    deals: "Waiting for the right price.",
    later: "Parked for now.",
    unsorted: "Tell me why you want it.",
  };
  const facts: string[] = [];
  if (saving > 0 && best) facts.push(`The same product is ${ft(saving)} cheaper at ${best.retailer}${best.condition !== "new" ? ` (${best.condition})` : ""}.`);
  if (atLow) facts.push("That's the lowest price in the last 60 days.");
  const reasoning = [i.priority?.reason ?? (i.comment ? "Not sorted yet." : "You didn't say why you saved it, so I can't judge how urgent it is."), ...facts].join(" ");

  const sameOffers = i.offers.filter((o) => o.kind !== "substitute" && o.price != null).sort((a, b) => (a.total ?? a.price!) - (b.total ?? b.price!));
  const historySource = saved?.history.length ? saved : best;

  return {
    id: i.missionId,
    name: i.title,
    brand: brand ?? "",
    image,
    url: saved && !isChat(saved.url) ? saved.url : null,
    price,
    savedPrice,
    note: i.comment ?? "",
    status,
    priority: bucket === "priority",
    bucket,
    ...(i.priority?.deadline ? { deadline: i.priority.deadline } : {}),
    ...(meta.occasion ? { occasion: meta.occasion } : {}),
    ...(meta.targetPrice != null ? { targetPrice: meta.targetPrice } : {}),
    timing,
    recommendation: { title: saving > 0 ? "Same product, lower price." : (titles[bucket] ?? "Saved."), reasoning },
    offers: sameOffers.map((o) => ({
      retailer: o.retailer,
      price: o.total ?? o.price ?? 0,
      delivery: o.shipping == null ? "Shipping not shown" : o.shipping === 0 ? "Free delivery" : `${ft(o.shipping)} delivery`,
      availability: o.inStock === false ? "Out of stock" : o.condition !== "new" ? o.condition[0].toUpperCase() + o.condition.slice(1) : "In stock",
      name: o.title,
      url: isChat(o.url) ? null : o.url,
      image: o.image ?? null,
      inStock: o.inStock,
      saved: o.kind === "saved",
      itemPrice: o.price,
      shipping: o.shipping,
      verified: o.kind === "saved" || (o.kind === "same_product" && o.condition === "new"),
    })),
    alternatives: subs.map((o) => ({
      name: o.title,
      brand: o.brand ?? "",
      image: o.image ?? null,
      price: o.total ?? o.price ?? 0,
      // Live offers have no note: say what's true (the agent picked it for this need, where it's sold).
      why:
        (o.note ?? "").replace(/^MOCK\.?\s*/, "") ||
        [i.comment ? `My pick for “${i.comment.trim().slice(0, 60)}”` : "A similar product to compare", `sold by ${o.retailer}`].join(" · "),
      url: isChat(o.url) ? null : o.url,
      retailer: o.retailer,
      inStock: o.inStock,
    })),
    history: historySource?.history.slice(-12) ?? [],
    simulated: i.offers.some((o) => o.simulated),
    search,
    currency: c?.currency ?? "HUF",
    savedAt: c?.createdAt ?? "",
    priceWhenSaved: priceWhenSaved(c),
    purchase: null,
  };
}

/** A bought item still on the wishlist: what was saved and what the user paid (no tracking any more). */
function boughtUiItem(m: typeof schema.missions.$inferSelect, c: Capture): UiItem {
  const price = c.price ?? 0;
  const paid = m.paidAmount ?? 0;
  return {
    id: m.id, name: c.title, brand: c.brand ?? "", image: c.imageUrl, url: isChat(c.url) ? null : c.url,
    price, savedPrice: price, note: c.rawComment ?? "", status: "bought", priority: false, bucket: "unsorted",
    timing: "Bought", recommendation: { title: "Bought.", reasoning: "You confirmed buying it." },
    offers: [], alternatives: [], history: [], simulated: false,
    search: { state: "idle", startedAt: null, understood: false, outcome: null },
    currency: c.currency ?? "HUF", savedAt: c.createdAt, priceWhenSaved: priceWhenSaved(c),
    purchase: { paid, at: m.updatedAt },
  };
}

export async function uiState(
  userId: string,
): Promise<{ items: UiItem[]; profile: UiProfile; userId: string; purchases: UiPurchase[]; savings: UiSavings; plan: AgentPlan | null }> {
  const ctx = await loadContext(userId, Date.now(), { allAlternatives: true });
  const db = await getDb();
  const ids = ctx.items.map((i) => i.missionId);
  const missions = ids.length ? await db.select().from(schema.missions).where(inArray(schema.missions.id, ids)) : [];
  const captures = missions.length ? await db.select().from(schema.captures).where(inArray(schema.captures.id, missions.map((m) => m.captureId))) : [];
  const capOf = (missionId: string) => captures.find((c) => c.id === missions.find((m) => m.id === missionId)?.captureId);
  const metas = await getSetting<Record<string, Meta>>(`ui_meta:${userId}`, {});
  const order = await getSetting<string[]>(`ui_order:${userId}`, []);
  const outcomes = await loadSearchOutcomes(ids);

  let items = ctx.items.map((i) => {
    const c = capOf(i.missionId);
    return toUiItem(i, metas[i.missionId] ?? {}, c?.imageUrl ?? null, c?.brand ?? null, searchStatus(missions.find((m) => m.id === i.missionId), outcomes.get(i.missionId) ?? null), c);
  });
  // Bought items: every one counts in the savings; they stay on the list until the user removes them.
  const bought = await db.select().from(schema.missions).where(and(eq(schema.missions.userId, userId), eq(schema.missions.state, "done"), eq(schema.missions.resolution, "bought")));
  const boughtCaps = bought.length ? await db.select().from(schema.captures).where(inArray(schema.captures.id, bought.map((m) => m.captureId))) : [];
  const purchases: UiPurchase[] = [];
  for (const m of bought) {
    const c = boughtCaps.find((x) => x.id === m.captureId);
    if (!c || m.paidAmount == null) continue;
    purchases.push({ id: m.id, name: c.title, priceWhenSaved: priceWhenSaved(c), currency: c.currency, paid: m.paidAmount, at: m.updatedAt });
    if (!metas[m.id]?.hidden) items.push(boughtUiItem(m, c));
  }
  // The user's own order wins; new items go on top.
  const pos = new Map(order.map((id, n) => [id, n]));
  items = items.sort((a, b) => (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1));

  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  const extra = await getSetting<Partial<ProfileExtra>>(`ui_profile:${userId}`, {});
  const learnedRetailers = ctx.preferences.filter((p) => p.key === "retailer" && p.direction === "likes").map((p) => p.value);
  const profile: UiProfile = {
    name: user?.name ?? "You",
    email: extra.email ?? "",
    monthlyBudget: extra.monthlyBudget ?? null,
    country: extra.country ?? "Hungary",
    language: extra.language ?? DEFAULT_LANGUAGE,
    currency: extra.currency ?? "HUF",
    preferences: extra.preferences ?? [],
    retailers: extra.retailers ?? learnedRetailers,
    notifications: extra.notifications ?? { deals: true, deadlines: true, weekly: false },
    learned: ctx.preferences.sort((a, b) => b.strength - a.strength).map((p) => ({ text: `${p.direction === "likes" ? "Likes" : "Avoids"} ${p.key.replace(/_/g, " ")}: ${p.value}`, strength: p.strength })),
    memory: ctx.memory.map((m) => ({ kind: m.kind, content: m.content, remindAt: m.remindAt })),
    telegramConnected: Boolean(user?.telegramChatId),
    telegramChatId: user?.telegramChatId ?? null,
    telegramUsername: user?.telegramUsername ? `@${user.telegramUsername}` : null,
    telegramBotUsername: (process.env.TELEGRAM_BOT_USERNAME?.trim() || "lurkagentbot").replace(/^@/, ""),
    agentProfile: null,
  };
  const ap = await loadAgentProfile(userId);
  if (ap)
    profile.agentProfile = {
      summary: ap.summary,
      traits: ap.traits.map((t) => ({ statement: t.statement, area: t.area, confidence: t.confidence })),
      brandsLiked: ap.brands.likes.map((b) => b.name),
      brandsAvoided: ap.brands.avoids.map((b) => b.name),
      priceSensitivity: ap.priceSensitivity.level,
      upcoming: ap.upcoming.map((u) => ({ what: u.what, date: u.date })),
      openQuestion: ap.openQuestion,
      builtAt: ap.builtAt,
    };
  const savings = { ...EMPTY_SAVINGS, ...(await getSetting<Partial<UiSavings>>(`ui_savings:${userId}`, {})) };
  // The plan only covers items still on the list (one removed since it was built drops out until the next rebuild).
  const stored = await loadPlan(userId);
  const onList = new Set(items.map((i) => i.id));
  const plan = stored ? { ...stored, items: stored.items.filter((p) => onList.has(p.missionId)) } : null;
  return { items, profile, userId, purchases, savings, plan };
}

/** The user adds something from the UI (no extension): stored like a capture with an unknown price unless they typed one. */
export async function addUiItem(userId: string, input: { name: string; url?: string | null; price?: number | null; note?: string | null; deadline?: string | null; brand?: string | null }) {
  const db = await getDb();
  const now = nowIso();
  const captureId = newId("cap");
  const missionId = newId("mis");
  const url = input.url?.trim() || `lurk://ui/${captureId}`;
  await db.transaction(async (tx) => {
    await tx.insert(schema.captures).values({
      id: captureId, userId, url, canonicalUrl: url, title: input.name.trim().slice(0, 200), brand: input.brand?.trim() || null, model: null, gtin: null,
      imageUrl: null, price: input.price && input.price > 0 ? Math.round(input.price) : null, currency: input.price ? "HUF" : null,
      rawComment: input.note?.trim() || null, details: null, extraction: { source: "ui" }, idempotencyKey: `ui_${captureId}`, createdAt: now,
    });
    await tx.insert(schema.missions).values({ id: missionId, userId, captureId, state: "active", researchStatus: "idle", revision: 1, createdAt: now, updatedAt: now });
    if (input.deadline && /^\d{4}-\d{2}-\d{2}$/.test(input.deadline))
      await tx.insert(schema.itemPriorities).values({ missionId, bucket: "upcoming", reason: `You need it by ${input.deadline}.`, deadline: input.deadline, setBy: "user", updatedAt: now });
  });
  return missionId;
}

async function assertOwn(userId: string, missionId: string) {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
  if (!m || m.userId !== userId) throw Object.assign(new Error("Item not found"), { status: 404 });
  return m;
}

async function setBucket(missionId: string, bucket: Bucket, reason: string, deadline?: string | null) {
  const db = await getDb();
  const [cur] = await db.select().from(schema.itemPriorities).where(eq(schema.itemPriorities.missionId, missionId)).limit(1);
  const row = { missionId, bucket, reason, deadline: deadline === undefined ? (cur?.deadline ?? null) : deadline, setBy: "user" as const, updatedAt: nowIso() };
  await db.insert(schema.itemPriorities).values(row).onConflictDoUpdate({ target: schema.itemPriorities.missionId, set: row });
}

export type UiAction =
  | { action: "remove"; id: string }
  | { action: "restore"; id: string }
  | { action: "priority"; id: string; on: boolean }
  | { action: "later"; id: string; on: boolean }
  | { action: "bucket"; id: string; bucket: Bucket }
  | { action: "note"; id: string; note: string }
  | { action: "rename"; id: string; title: string }
  | { action: "deadline"; id: string; deadline: string | null }
  | { action: "meta"; id: string; targetPrice?: number | null; occasion?: string | null }
  | { action: "order"; ids: string[] }
  | { action: "purchase"; id: string; paid: number }
  | { action: "goal"; goal: { id?: string | undefined; name: string; cost: number | null; currency: string } }
  | { action: "goal_remove"; goalId: string }
  | { action: "goal_prompt_skip" }
  | { action: "profile_reject"; statement: string }
  | { action: "nudge_dismiss"; id: string; kind: NudgeKind }
  | { action: "nudge_snooze"; id: string; until: string; remindAt?: string | null | undefined }
  | { action: "profile"; patch: Partial<ProfileExtra> & { name?: string; telegramChatId?: string | null; telegramUsername?: string | null } };

export async function applyUiAction(userId: string, a: UiAction): Promise<void> {
  const db = await getDb();
  if (a.action === "order") return putSetting(`ui_order:${userId}`, a.ids.slice(0, 500));
  if (a.action === "profile") {
    // The Telegram link is the sign-in identity now (set by the bot, proven with a code), so it can't be
    // edited from the profile: telegramChatId / telegramUsername in the patch are ignored.
    const { name, telegramChatId: _chat, telegramUsername: _tg, ...rest } = a.patch;
    if (name?.trim()) await db.update(schema.users).set({ name: name.trim().slice(0, 60) }).where(eq(schema.users.id, userId));
    const cur = await getSetting<Partial<ProfileExtra>>(`ui_profile:${userId}`, {});
    const nextExtra: Partial<ProfileExtra> = { ...cur, ...rest };
    return putSetting(`ui_profile:${userId}`, nextExtra);
  }
  if (a.action === "profile_reject") return rejectProfileStatement(userId, a.statement);
  if (a.action === "goal" || a.action === "goal_remove" || a.action === "goal_prompt_skip") {
    const cur = { ...EMPTY_SAVINGS, ...(await getSetting<Partial<UiSavings>>(`ui_savings:${userId}`, {})) };
    if (a.action === "goal_prompt_skip") cur.goalPromptSkipped = true;
    else if (a.action === "goal_remove") cur.goals = cur.goals.filter((g) => g.id !== a.goalId);
    else {
      const goal: UiGoal = { id: a.goal.id || newId("goal"), name: a.goal.name.trim().slice(0, 60), cost: a.goal.cost, currency: a.goal.currency };
      cur.goals = cur.goals.some((g) => g.id === goal.id) ? cur.goals.map((g) => (g.id === goal.id ? goal : g)) : [...cur.goals, goal].slice(-20);
    }
    return putSetting(`ui_savings:${userId}`, cur);
  }
  const m = await assertOwn(userId, a.id);
  switch (a.action) {
    case "remove":
      // A bought item only leaves the list: its purchase still counts in the savings.
      if (m.resolution === "bought") {
        const metas = await getSetting<Record<string, Meta>>(`ui_meta:${userId}`, {});
        metas[m.id] = { ...metas[m.id], hidden: true };
        return putSetting(`ui_meta:${userId}`, metas);
      }
      await db.update(schema.missions).set({ state: "done", resolution: "not_needed", updatedAt: nowIso() }).where(eq(schema.missions.id, m.id));
      return;
    case "purchase":
      // One purchase per item: confirming again replaces what was paid.
      await db.update(schema.missions).set({ state: "done", resolution: "bought", paidAmount: a.paid, updatedAt: nowIso() }).where(eq(schema.missions.id, m.id));
      return;
    case "nudge_dismiss":
    case "nudge_snooze": {
      const cur = { ...EMPTY_SAVINGS, ...(await getSetting<Partial<UiSavings>>(`ui_savings:${userId}`, {})) };
      if (a.action === "nudge_dismiss") cur.dismissed = { ...cur.dismissed, [m.id]: [...new Set([...(cur.dismissed[m.id] ?? []), a.kind])] };
      else {
        cur.snoozed = { ...cur.snoozed, [m.id]: a.until };
        // "Remind me tomorrow": the agent's reminders reach the user on Telegram (sent by the agent tick).
        if (a.remindAt) {
          const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
          const [c] = await db.select().from(schema.captures).where(eq(schema.captures.id, m.captureId)).limit(1);
          if (u?.telegramChatId && c) await remember(userId, { kind: "reminder", content: `Revisit ${c.title} on your wishlist`, remindAt: a.remindAt, missionId: m.id, source: "action" });
        }
      }
      return putSetting(`ui_savings:${userId}`, cur);
    }
    case "restore":
      // Undoing a bought item's removal only puts it back on the list; the purchase stays.
      if (m.resolution === "bought") {
        const metas = await getSetting<Record<string, Meta>>(`ui_meta:${userId}`, {});
        metas[m.id] = { ...metas[m.id], hidden: false };
        return putSetting(`ui_meta:${userId}`, metas);
      }
      await db.update(schema.missions).set({ state: "active", resolution: null, updatedAt: nowIso() }).where(eq(schema.missions.id, m.id));
      return;
    case "priority":
      return setBucket(m.id, a.on ? "priority" : "deals", a.on ? "Marked as a priority by you." : "Unmarked as a priority by you.");
    case "later":
      return setBucket(m.id, a.on ? "later" : "deals", a.on ? "Saved for later by you." : "Back on your active list.");
    case "bucket":
      return setBucket(m.id, a.bucket, `Moved to ${BUCKET_LABELS[a.bucket]} by you.`);
    case "rename":
      if (a.title.trim()) await db.update(schema.captures).set({ title: a.title.trim().slice(0, 200) }).where(eq(schema.captures.id, m.captureId));
      return;
    case "note":
      await db.update(schema.captures).set({ rawComment: a.note.trim().slice(0, 1000) || null }).where(eq(schema.captures.id, m.captureId));
      return;
    case "deadline": {
      const [cur] = await db.select().from(schema.itemPriorities).where(eq(schema.itemPriorities.missionId, m.id)).limit(1);
      if (cur) await db.update(schema.itemPriorities).set({ deadline: a.deadline, updatedAt: nowIso() }).where(eq(schema.itemPriorities.missionId, m.id));
      else await setBucket(m.id, a.deadline ? "upcoming" : "unsorted", a.deadline ? `You need it by ${a.deadline}.` : "No reason given yet.", a.deadline);
      return;
    }
    case "meta": {
      const metas = await getSetting<Record<string, Meta>>(`ui_meta:${userId}`, {});
      const cur = metas[m.id] ?? {};
      if (a.targetPrice !== undefined) cur.targetPrice = a.targetPrice ?? undefined;
      if (a.occasion !== undefined) cur.occasion = a.occasion?.trim() || undefined;
      metas[m.id] = cur;
      return putSetting(`ui_meta:${userId}`, metas);
    }
  }
}
