import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { format, huf } from "@lurk/shared";
import { getDb, schema } from "../db";
import { runPrompt } from "../llm/run";
import { planPrompt, type PlanDecision, type PlanInput, type PlanOutput } from "../llm/prompts/agent-plan";
import { logEvent } from "../log";
import { createNotification } from "../notify";
import { cheapestSame, loadContext, savedOffer, type AgentContext, type OfferFact, type WishItem } from "./context";
import { budapest, DAILY_CAP, isProactive, QUIET_FROM, QUIET_TO } from "./nudges";
import { profileLines } from "./profile";

/**
 * The personalized purchasing plan: one cross-product look at the whole wishlist (agent-plan prompt) turned into a
 * decision per item (buy now / buy by / wait / consider an alternative / drop), an order, and insights across items.
 * The model only picks offer IDs; code checks them against each item's offers and computes every amount. Stored in
 * settings `agent_plan:<userId>`; rebuilt in the tick when the list, prices, profile, budget or goals change.
 * New buy-now and better-alternative decisions are sent to the user (in-app + Telegram) once each.
 */

export interface PlanOption {
  offerId: string;
  title: string;
  store: string;
  /** Total incl. known delivery, from the offer data (never from the model). */
  total: number | null;
  url: string | null;
  kind: "saved" | "same" | "alternative";
  inStock: boolean | null;
  /** Total minus the listing they saved (negative = cheaper), when both are known. Optional in older plans. */
  vsSaved?: number | null;
}
export interface PlanItem {
  missionId: string;
  title: string;
  rank: number;
  decision: PlanDecision;
  buyBy: string | null;
  reason: string;
  option: PlanOption | null;
  /** What it would cost: the chosen option, else the cheapest same product, else the saved listing. */
  price: number | null;
}
export interface AgentPlan {
  headline: string;
  items: PlanItem[];
  insights: { kind: string; text: string; missionIds: string[] }[];
  money: { plannedThisMonth: number; plannedCount: number; unknownPrices: number; budget: number | null; currency: "HUF" };
  builtAt: string;
  hash: string;
}

const REBUILD_EVERY_MIN = Number(process.env.AGENT_PLAN_MINUTES ?? 20);
const PLAN_KEY = (u: string) => `agent_plan:${u}`;
const MONEY = /(\d[\d\s.,]*\s?(k\b|ft\b|huf|forint|eur|€|\$|usd)|[$€]\s?\d)/i;
const DAY = 86_400_000;

async function getJson<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key)).limit(1);
  try {
    return row ? (JSON.parse(row.value) as T) : fallback;
  } catch {
    return fallback;
  }
}
async function putJson(key: string, value: unknown) {
  const db = await getDb();
  const v = JSON.stringify(value);
  await db.insert(schema.settings).values({ key, value: v }).onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
}

const sameOffers = (i: WishItem) => i.offers.filter((o) => o.kind !== "substitute" && (o.total ?? o.price) != null);
const alternatives = (i: WishItem) => i.offers.filter((o) => o.kind === "substitute" && o.total != null).sort((a, b) => a.total! - b.total!).slice(0, 4);
const totalOf = (o: OfferFact) => o.total ?? o.price ?? null;

/** " That's 3 000 Ft less than where you saved it." (or more), from the numbers in code. */
const vsSavedText = (d: number | null | undefined) =>
  d == null || d === 0 ? "" : ` That's ${ft(Math.abs(d))} ${d < 0 ? "less" : "more"} than where you saved it.`;

function option(o: OfferFact, i: WishItem): PlanOption {
  const saved = savedOffer(i);
  const mine = saved ? totalOf(saved) : null;
  const total = totalOf(o);
  return {
    vsSaved: o.kind !== "saved" && mine != null && total != null ? total - mine : null,
    offerId: o.id,
    title: o.title,
    store: o.retailer,
    total: totalOf(o),
    url: o.url.startsWith("lurk://") ? null : o.url,
    kind: o.kind === "saved" ? "saved" : o.kind === "substitute" ? "alternative" : "same",
    inStock: o.inStock,
  };
}

/** The item's price as things stand: cheapest identical offer, else the listing they saved. */
function currentPrice(i: WishItem): number | null {
  const best = cheapestSame(i);
  const saved = savedOffer(i);
  return best?.total ?? (saved ? totalOf(saved) : null);
}

export function planInput(ctx: AgentContext, budget: PlanInput["budget"], goals: PlanInput["goals"], nowMs = Date.now()): PlanInput {
  return {
    now: new Date(nowMs).toISOString().slice(0, 16) + "Z",
    profile: profileLines(ctx.agentProfile),
    budget,
    goals,
    items: ctx.items.map((i) => {
      const saved = savedOffer(i);
      const savedTotal = saved ? totalOf(saved) : null;
      return {
        missionId: i.missionId,
        title: i.title.slice(0, 120),
        note: i.comment?.slice(0, 300) ?? null,
        section: i.priority?.bucket ?? "unsorted",
        movedByUser: i.priority?.setBy === "user",
        deadline: i.priority?.deadline ?? null,
        daysSinceSaved: Math.floor((nowMs - Date.parse(i.savedAt)) / DAY),
        savedPrice: savedTotal,
        sameOffers: sameOffers(i).map((o) => ({
          offerId: o.id,
          store: o.retailer,
          total: totalOf(o),
          inStock: o.inStock,
          isSavedListing: o.kind === "saved",
          atSixtyDayLow: o.stats?.isNew60Low ?? false,
          belowSavedPrice: savedTotal != null && totalOf(o) != null ? totalOf(o)! < savedTotal : null,
        })),
        savedAt: saved && !saved.url.startsWith("lurk://") ? saved.retailer : null,
        // Each alternative against the listing they saved: cheaper or not, and whether it's the same store.
        alternatives: alternatives(i).map((o) => ({
          offerId: o.id,
          title: o.title.slice(0, 100),
          store: o.retailer,
          total: o.total,
          inStock: o.inStock,
          cheaperThanSaved: savedTotal != null ? o.total! < savedTotal : null,
          sameStoreAsSaved: saved != null && o.retailer === saved.retailer,
        })),
      };
    }),
  };
}

/** Keep the model to the data: every item once, offers that belong to the item, no amounts, valid dates. */
export function checkPlan(o: PlanOutput, ctx: AgentContext): Omit<AgentPlan, "builtAt" | "hash" | "money"> {
  const byId = new Map(ctx.items.map((i) => [i.missionId, i]));
  const seen = new Set<string>();
  const fallbackReason: Record<PlanDecision, string> = {
    buy_now: "This is a good moment to buy it.",
    buy_by: "You need it by a date; no reason to buy today.",
    wait: "No rush yet; I'm watching the price.",
    consider_alternative: "There's an option that fits you better.",
    drop: "You might not need this one.",
  };
  const items: PlanItem[] = [];
  for (const x of [...o.items].sort((a, b) => a.rank - b.rank)) {
    const i = byId.get(x.missionId);
    if (!i || seen.has(x.missionId)) continue;
    seen.add(x.missionId);
    let decision = x.decision;
    let opt: PlanOption | null = null;
    if (x.offerId) {
      const offer = i.offers.find((f) => f.id === x.offerId);
      const fits = offer && (decision === "consider_alternative" ? offer.kind === "substitute" : offer.kind !== "substitute");
      if (fits) opt = option(offer, i);
    }
    // Buying the same product: never at a store that costs more than the cheapest one in stock.
    const cheapest = cheapestSame(i);
    if ((decision === "buy_now" || decision === "buy_by") && opt && cheapest && (opt.total == null || opt.total > cheapest.total!)) opt = option(cheapest, i);
    // An alternative without a valid alternative isn't a recommendation: keep watching instead.
    if (decision === "consider_alternative" && !opt) decision = "wait";
    if ((decision === "buy_now" || decision === "buy_by") && !opt) {
      const best = cheapest ?? savedOffer(i);
      opt = best ? option(best, i) : null;
    }
    const modelBuyBy = decision === "buy_by" && x.buyBy && /^\d{4}-\d{2}-\d{2}$/.test(x.buyBy) && !Number.isNaN(Date.parse(x.buyBy)) ? x.buyBy : null;
    // An alternative for an item the user needs by a date is a purchase by that date too (counts in "This month").
    const buyBy = modelBuyBy ?? (decision === "consider_alternative" ? i.priority?.deadline ?? null : null);
    const reason = x.reason.trim() && !MONEY.test(x.reason) ? x.reason.trim() : fallbackReason[decision];
    items.push({ missionId: i.missionId, title: i.title, rank: 0, decision, buyBy, reason, option: opt, price: opt?.total ?? currentPrice(i) });
  }
  // Anything the model left out still appears (watching), after the rest.
  for (const i of ctx.items)
    if (!seen.has(i.missionId))
      items.push({ missionId: i.missionId, title: i.title, rank: 0, decision: "wait", buyBy: null, reason: "Not planned yet; I'm watching it.", option: null, price: currentPrice(i) });
  items.forEach((it, n) => (it.rank = n + 1));
  return {
    headline: o.headline.trim() && !MONEY.test(o.headline) ? o.headline.trim() : "",
    items,
    insights: o.insights.flatMap((s) => {
      const ids = s.missionIds.filter((id) => byId.has(id));
      return ids.length && s.text.trim() && !MONEY.test(s.text) ? [{ kind: s.kind, text: s.text.trim(), missionIds: ids }] : [];
    }),
  };
}

/** Planned spending this month, computed in code: buy-now and buy-by within a month, at known prices. */
export function planMoney(items: PlanItem[], budget: number | null, nowMs = Date.now()): AgentPlan["money"] {
  const planned = items.filter(
    (i) =>
      i.decision === "buy_now" ||
      (i.decision === "buy_by" && (!i.buyBy || Date.parse(i.buyBy) - nowMs <= 31 * DAY)) ||
      // A cheaper alternative for something needed by a date this month: count the alternative's price.
      (i.decision === "consider_alternative" && !!i.buyBy && Date.parse(i.buyBy) - nowMs <= 31 * DAY),
  );
  return {
    plannedThisMonth: planned.reduce((s, i) => s + (i.price ?? 0), 0),
    plannedCount: planned.length,
    unknownPrices: planned.filter((i) => i.price == null).length,
    budget,
    currency: "HUF",
  };
}

export async function loadPlan(userId: string): Promise<AgentPlan | null> {
  return getJson<AgentPlan | null>(PLAN_KEY(userId), null);
}

/** Rebuild the plan when the list, prices, profile, budget or goals changed (at most every REBUILD_EVERY_MIN). */
export async function buildPlan(userId: string, opts: { force?: boolean; nowMs?: number } = {}): Promise<{ plan: AgentPlan | null; rebuilt: boolean; sent: number }> {
  const nowMs = opts.nowMs ?? Date.now();
  const ctx = await loadContext(userId, nowMs);
  const previous = await loadPlan(userId);
  if (!ctx.items.length) {
    if (previous) await putJson(PLAN_KEY(userId), null);
    return { plan: null, rebuilt: false, sent: 0 };
  }
  const ui = await getJson<{ monthlyBudget?: number | null }>(`ui_profile:${userId}`, {});
  const savings = await getJson<{ goals?: { name: string; cost: number | null; currency: string }[] }>(`ui_savings:${userId}`, {});
  const budget = ui.monthlyBudget ? { monthly: ui.monthlyBudget, currency: "HUF" } : null;
  const goals = (savings.goals ?? []).map((g) => ({ name: g.name, cost: g.cost, currency: g.currency }));
  const input = planInput(ctx, budget, goals, nowMs);
  const hash = createHash("sha256")
    .update(JSON.stringify([input.items, input.profile, budget, goals]).replace(/"daysSinceSaved":\d+,?/g, ""))
    .digest("hex")
    .slice(0, 16);
  if (!opts.force && previous) {
    if (previous.hash === hash) return { plan: previous, rebuilt: false, sent: 0 };
    if (nowMs - Date.parse(previous.builtAt) < REBUILD_EVERY_MIN * 60_000) return { plan: previous, rebuilt: false, sent: 0 };
  }
  const r = await runPrompt(planPrompt, input, { fallback: () => null as unknown as PlanOutput });
  if (r.fallbackUsed || !r.output) return { plan: previous, rebuilt: false, sent: 0 };
  const checked = checkPlan(r.output, ctx);
  const plan: AgentPlan = { ...checked, money: planMoney(checked.items, budget?.monthly ?? null, nowMs), builtAt: new Date(nowMs).toISOString(), hash };
  await putJson(PLAN_KEY(userId), plan);
  const sent = await bringOptions(userId, plan, previous, nowMs);
  logEvent("agent.plan", { userId, items: plan.items.length, decisions: countBy(plan.items.map((i) => i.decision)), insights: plan.insights.length, sent });
  return { plan, rebuilt: true, sent };
}

const countBy = (xs: string[]) => xs.reduce<Record<string, number>>((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {});
const ft = (n: number | null) => (n == null ? "" : format(huf(n)));

/**
 * Bring the right option at the right time: a new "buy now" or "better alternative" in the plan is sent once
 * (in-app + Telegram), outside quiet hours and within the daily limit shared with the other nudges.
 */
export async function bringOptions(userId: string, plan: AgentPlan, previous: AgentPlan | null, nowMs = Date.now()): Promise<number> {
  const { hour, date } = budapest(nowMs);
  if (hour >= QUIET_FROM || hour < QUIET_TO) return 0;
  const db = await getDb();
  const sentToday = (await db.select().from(schema.notifications).where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.channel, "in_app"))))
    .map((n) => ({ missionId: n.missionId, createdAt: n.createdAt, dedupeKey: n.dedupeKey }))
    .filter((r) => isProactive(r) && budapest(Date.parse(r.createdAt)).date === date).length;
  let room = DAILY_CAP - sentToday;
  let sent = 0;
  const before = new Map((previous?.items ?? []).map((i) => [i.missionId, i]));
  for (const it of plan.items) {
    if (room <= 0) break;
    if ((it.decision !== "buy_now" && it.decision !== "consider_alternative") || !it.option) continue;
    const was = before.get(it.missionId);
    if (was && was.decision === it.decision && was.option?.offerId === it.option.offerId) continue;
    const price = it.option.total;
    const ok = await createNotification({
      missionId: it.missionId,
      type: it.decision === "buy_now" ? "plan_buy_now" : "plan_alternative",
      offerId: it.option.offerId,
      price,
      title: it.decision === "buy_now" ? `Good time to buy: ${it.title.slice(0, 60)}` : `A better option for ${it.title.slice(0, 50)}`,
      body:
        (it.decision === "buy_now"
          ? `${it.reason} ${it.option.store}${price != null ? `: ${ft(price)}` : ""}.`
          : `${it.reason} ${it.option.title.slice(0, 80)} at ${it.option.store}${price != null ? `: ${ft(price)}` : ""}.`) + vsSavedText(it.option.vsSaved),
    });
    if (ok) {
      sent++;
      room--;
    }
  }
  return sent;
}
