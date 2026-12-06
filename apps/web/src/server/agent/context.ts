import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb, schema } from "../db";
import { priceStats, totalOf, type PriceStats } from "./prices";
import { loadAgentProfile, type AgentProfile } from "./profile";

/** Everything the agent knows, loaded live from the database. Money is integer HUF; null = unknown. */

export type OfferKind = "saved" | "same_product" | "substitute";
export type Bucket = "priority" | "deals" | "later" | "upcoming" | "unsorted";

export interface OfferFact {
  id: string;
  kind: OfferKind;
  title: string;
  retailer: string;
  /** Product photo and brand from the store page (live offers), when known. */
  image?: string | null;
  brand?: string | null;
  condition: string;
  url: string;
  note: string | null;
  inStock: boolean | null;
  price: number | null;
  shipping: number | null;
  total: number | null;
  stats: PriceStats | null;
  /** Observed prices, oldest first (for charts). */
  history: number[];
  simulated: boolean;
  /** Today's price itself is simulated (not read from the store). */
  priceSimulated?: boolean;
}

export interface WishItem {
  missionId: string;
  title: string;
  brand: string | null;
  category: string | null;
  comment: string | null;
  savedAt: string;
  offers: OfferFact[];
  priority: { bucket: Bucket; reason: string; deadline: string | null; setBy: "agent" | "user" } | null;
}

export interface MemoryFact {
  id: string;
  kind: "fact" | "goal" | "reminder";
  content: string;
  remindAt: string | null;
  missionId: string | null;
  createdAt: string;
}

export interface PreferenceFact {
  id: string;
  key: string;
  value: string;
  direction: "likes" | "avoids";
  strength: number;
}

export const CHAT_HISTORY_LIMIT = 10;

export interface UserProfileFact {
  name: string | null;
  persona: string | null;
  about: string | null;
  country: string | null;
  currency: string | null;
  monthlyBudget: number | null;
  statedPreferences: string[];
  favoriteRetailers: string[];
  savingGoals: { name: string; cost: number | null; currency: string }[];
}

export interface AgentContext {
  userId: string;
  userName: string;
  /** The language set in the user's account (website profile); the agent replies in it. */
  language: string;
  profile: UserProfileFact;
  /** The agent's own picture of the user, built from what they do (agent/profile.ts); null until built. */
  agentProfile: AgentProfile | null;
  now: string;
  items: WishItem[];
  memory: MemoryFact[];
  preferences: PreferenceFact[];
  history: { role: "user" | "agent"; text: string; createdAt: string }[];
}

export const DEFAULT_LANGUAGE = "English";

/**
 * `allAlternatives`: the website lists every alternative (each marked "X more" or "X less" than the saved listing);
 * the agent's own view (chat, plan, nudges) never includes ones that cost more.
 */
export async function loadContext(userId: string, nowMs = Date.now(), opts: { allAlternatives?: boolean } = {}): Promise<AgentContext> {
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  const missions = await db.select().from(schema.missions).where(and(eq(schema.missions.userId, userId), ne(schema.missions.state, "done")));
  const captureIds = missions.map((m) => m.captureId);
  const missionIds = missions.map((m) => m.id);
  const captures = captureIds.length ? await db.select().from(schema.captures).where(inArray(schema.captures.id, captureIds)) : [];
  const recs = missionIds.length
    ? await db.select().from(schema.recommendations).where(inArray(schema.recommendations.missionId, missionIds)).orderBy(desc(schema.recommendations.createdAt))
    : [];
  const latestRec = new Map<string, (typeof recs)[number]>();
  for (const r of recs) if (!latestRec.has(r.missionId)) latestRec.set(r.missionId, r);
  const offerIds = [...new Set([...latestRec.values()].flatMap((r) => [...r.exactOfferIds, ...r.alternativeOfferIds]))];
  const offers = offerIds.length ? await db.select().from(schema.offers).where(inArray(schema.offers.id, offerIds)) : [];
  const obs = offerIds.length ? await db.select().from(schema.priceObservations).where(inArray(schema.priceObservations.offerId, offerIds)) : [];
  const obsBy = new Map<string, typeof obs>();
  for (const o of obs) obsBy.set(o.offerId, [...(obsBy.get(o.offerId) ?? []), o]);
  const offerBy = new Map(offers.map((o) => [o.id, o]));
  const prios = missionIds.length ? await db.select().from(schema.itemPriorities).where(inArray(schema.itemPriorities.missionId, missionIds)) : [];
  const prioBy = new Map(prios.map((p) => [p.missionId, p]));

  const items: WishItem[] = [];
  for (const m of missions) {
    const c = captures.find((x) => x.id === m.captureId);
    if (!c) continue;
    const rec = latestRec.get(m.id);
    let savedFound = false;
    const fact = (id: string, sameProduct: boolean): OfferFact | null => {
      const o = offerBy.get(id);
      if (!o) return null;
      const list = (obsBy.get(id) ?? []).sort((a, b) => a.seq - b.seq);
      const last = list[list.length - 1];
      let kind: OfferKind = sameProduct ? "same_product" : "substitute";
      if (sameProduct && !savedFound && o.url === c.url) {
        kind = "saved";
        savedFound = true;
      }
      const price = last?.price ?? null;
      const shipping = last ? last.shipping : null;
      return {
        id, kind, title: o.title, retailer: o.retailer, image: o.imageUrl, brand: o.brand, condition: o.condition, url: o.url, note: o.notes,
        inStock: last?.inStock ?? null, price, shipping, total: totalOf(price, shipping),
        stats: priceStats(list, nowMs), history: list.map((x) => x.price), simulated: o.source !== "manual_snapshot" || last?.source === "simulated", priceSimulated: last?.source === "simulated",
      };
    };
    const offerFacts = [
      ...(rec?.exactOfferIds ?? []).map((id) => fact(id, true)),
      ...(rec?.alternativeOfferIds ?? []).map((id) => fact(id, false)),
    ].filter((x): x is OfferFact => !!x);
    if (!savedFound) {
      // Real captures have no offer row: the saved listing comes from the capture itself.
      offerFacts.unshift({
        id: `capture:${c.id}`, kind: "saved", title: c.title, retailer: hostOf(c.url), condition: "new", url: c.url, note: null,
        inStock: null, price: c.price, shipping: null, total: null, stats: null, history: [], simulated: false,
      });
    }
    const p = prioBy.get(m.id);
    items.push({
      missionId: m.id, title: c.title, brand: c.brand, category: offers.find((o) => rec?.exactOfferIds[0] === o.id)?.category ?? null,
      comment: c.rawComment, savedAt: c.createdAt, offers: opts.allAlternatives ? offerFacts : withoutPricierAlternatives(offerFacts),
      priority: p ? { bucket: p.bucket, reason: p.reason, deadline: p.deadline, setBy: p.setBy } : null,
    });
  }
  items.sort((a, b) => b.savedAt.localeCompare(a.savedAt));

  const memory = (await db.select().from(schema.userMemory).where(eq(schema.userMemory.userId, userId))).filter((x) => x.status === "active")
    .map((x) => ({ id: x.id, kind: x.kind, content: x.content, remindAt: x.remindAt, missionId: x.missionId, createdAt: x.createdAt }));
  const preferences = (await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId)))
    .map((x) => ({ id: x.id, key: x.key, value: x.value, direction: x.direction, strength: x.strength }));
  const history = (await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, userId)).orderBy(desc(schema.chatMessages.createdAt)).limit(CHAT_HISTORY_LIMIT))
    .reverse().map((x) => ({ role: x.role, text: x.text, createdAt: x.createdAt }));

  const settingKeys = [`ui_profile:${userId}`, `ui_savings:${userId}`];
  const settingRows = await db.select().from(schema.settings).where(inArray(schema.settings.key, settingKeys));
  const settingsByKey = new Map(settingRows.map((r) => [r.key, r.value]));
  const uiProfile = parseJsonObject(settingsByKey.get(`ui_profile:${userId}`));
  const uiSavings = parseJsonObject(settingsByKey.get(`ui_savings:${userId}`));

  const profile: UserProfileFact = {
    name: user?.name && user.name !== "New user" && user.name !== "You" ? user.name : null,
    persona: user?.persona ?? null,
    about: user?.about ?? null,
    country: typeof uiProfile.country === "string" ? uiProfile.country : null,
    currency: typeof uiProfile.currency === "string" ? uiProfile.currency : null,
    monthlyBudget: typeof uiProfile.monthlyBudget === "number" ? uiProfile.monthlyBudget : null,
    statedPreferences: Array.isArray(uiProfile.preferences) ? uiProfile.preferences.filter((x): x is string => typeof x === "string") : [],
    favoriteRetailers: Array.isArray(uiProfile.retailers) ? uiProfile.retailers.filter((x): x is string => typeof x === "string") : [],
    savingGoals: Array.isArray(uiSavings.goals)
      ? uiSavings.goals
          .filter((g): g is Record<string, unknown> => !!g && typeof g === "object")
          .map((g) => ({
            name: String(g.name ?? ""),
            cost: typeof g.cost === "number" ? g.cost : null,
            currency: typeof g.currency === "string" ? g.currency : "HUF",
          }))
          .filter((g) => g.name)
      : [],
  };

  const language = (typeof uiProfile.language === "string" && uiProfile.language.trim()) || DEFAULT_LANGUAGE;
  const agentProfile = await loadAgentProfile(userId);
  return { userId, userName: user?.name ?? "you", language, profile, agentProfile, now: new Date(nowMs).toISOString(), items, memory, preferences, history };
}

function parseJsonObject(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function hostOf(url: string): string {
  if (url.startsWith("lurk://chat/")) return "added in chat";
  try { return new URL(url).host.replace(/^www\./, ""); } catch { return "unknown shop"; }
}

/**
 * Second line of defence against the search returning dearer products: an alternative (a different product)
 * that costs more than the item the user saved, or whose price is unknown, is never shown to the agent.
 * Totals when the saved total is known, else item prices (shipping is often unknown). Without a known saved
 * price, nothing is dropped. Same-product offers at other shops are kept: they're the same thing, priced honestly.
 */
export function withoutPricierAlternatives(offers: OfferFact[]): OfferFact[] {
  const saved = offers.find((o) => o.kind === "saved");
  const useTotal = saved?.total != null;
  const ref = useTotal ? saved!.total! : (saved?.price ?? null);
  if (ref == null) return offers;
  return offers.filter((o) => {
    const cost = useTotal ? o.total : o.price;
    return o.kind !== "substitute" || (cost != null && cost < ref);
  });
}

/** The saved listing for an item. */
export const savedOffer = (i: WishItem) => i.offers.find((o) => o.kind === "saved") ?? null;

/** Cheapest in-stock offer of the identical product with a fully known total (saved listing included). */
export function cheapestSame(i: WishItem): OfferFact | null {
  const c = i.offers.filter((o) => o.kind !== "substitute" && o.total != null && o.inStock !== false);
  c.sort((a, b) => a.total! - b.total!);
  return c[0] ?? null;
}
