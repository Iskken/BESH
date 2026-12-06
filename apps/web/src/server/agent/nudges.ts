import type { AgentContext, OfferFact, WishItem } from "./context";
import { cheapestSame, savedOffer } from "./context";
import { money } from "./render";

/**
 * Rule-based proactive messages. Code decides WHEN and ABOUT WHAT, and writes the text from offer data.
 * No LLM: every message is predictable, works without AI quota, and never states a number the data doesn't hold.
 *
 * Triggers (each fires once per item and situation; the dedupe key encodes the situation):
 *   deadline      buy-before date within 3 days
 *   cheaper       the identical product is ≥5% cheaper at another shop than where it was saved
 *   stock         saved listing is out of stock, the same product is in stock elsewhere (Priority/Upcoming only)
 *   alternatives  the search found alternatives that cost less than where it was saved (or any, when that price
 *                 is unknown), for items saved in the last 7 days
 *   stale         saved ≥14 days ago, no deadline, not in Priority: "still want it?" once
 *
 * Policy (sendable): quiet hours 22:00–08:00 Budapest, at most 2 proactive messages per user per day,
 * a 3-day pause per item after any proactive message, the most important trigger first, one per run.
 */

export type NudgeKind = "deadline" | "cheaper" | "stock" | "alternatives" | "stale";
export const NUDGE_KINDS: NudgeKind[] = ["deadline", "cheaper", "stock", "alternatives", "stale"];
/** Lower is more important. */
const RANK: Record<NudgeKind, number> = { deadline: 1, cheaper: 2, stock: 3, alternatives: 4, stale: 5 };

export const DEADLINE_DAYS = 3;
export const CHEAPER_MIN_PERCENT = 5;
export const STALE_DAYS = 14;
export const ALTERNATIVES_MAX_AGE_DAYS = 7;
export const DAILY_CAP = 2;
export const ITEM_PAUSE_HOURS = 72;
export const QUIET_FROM = 22;
export const QUIET_TO = 8;

export interface Nudge {
  kind: NudgeKind;
  missionId: string;
  /** Notification type; together with offerId and price it is the dedupe key (one message per situation). */
  type: string;
  offerId: string | null;
  price: number | null;
  title: string;
  body: string;
  rank: number;
}

const DAY = 86_400_000;

/** Calendar date and hour in Budapest. */
export function budapest(nowMs: number): { date: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(nowMs))
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Whole days from today (Budapest) to an ISO date; negative = past. */
export function daysUntil(isoDate: string, nowMs: number): number {
  return Math.round((Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${budapest(nowMs).date}T00:00:00Z`)) / DAY);
}

const totalText = (o: OfferFact) => (o.total != null ? `${money(o.total)} incl. shipping` : o.price != null ? `${money(o.price)} + unknown shipping` : "an unknown price");
const sim = (o: OfferFact | null | undefined) => (o?.priceSimulated ? " (Simulated price data.)" : "");
/** Cut long store titles at a word boundary. */
const short = (s: string, n = 60) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);
const dateText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export interface FindOptions {
  /** Demo: relax the time thresholds (any deadline ahead, any saving, any age) so a trigger can be shown live. */
  demo?: boolean;
}

function deadlineNudge(i: WishItem, nowMs: number, demo: boolean): Nudge | null {
  const d = i.priority?.deadline;
  if (!d) return null;
  const n = daysUntil(d, nowMs);
  if (n < 0 || (!demo && n > DEADLINE_DAYS)) return null;
  const best = cheapestSame(i) ?? savedOffer(i);
  const when = n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
  const price = best && (best.total != null || best.price != null) ? ` Best price right now: ${totalText(best)} at ${best.retailer}.` : "";
  return {
    kind: "deadline", missionId: i.missionId, type: `nudge_deadline:${d}`, offerId: null, price: null, rank: RANK.deadline,
    title: `${short(i.title)}: you wanted it by ${dateText(d)}`,
    body: `That's ${when}.${price}${sim(best)}`,
  };
}

function cheaperNudge(i: WishItem, demo: boolean): Nudge | null {
  const saved = savedOffer(i);
  if (!saved) return null;
  // Compare totals when both are known; otherwise compare item prices and say shipping is unknown (never as 0).
  const same = i.offers.filter((o) => o.kind === "same_product" && o.inStock !== false);
  const byTotal = saved.total != null ? same.filter((o) => o.total != null).sort((a, b) => a.total! - b.total!)[0] : undefined;
  const useTotal = !!byTotal && byTotal.total! < saved.total!;
  const byPrice = !useTotal && saved.price != null ? same.filter((o) => o.price != null).sort((a, b) => a.price! - b.price!)[0] : undefined;
  const best = useTotal ? byTotal! : byPrice;
  if (!best) return null;
  const mine = useTotal ? saved.total! : saved.price!;
  const theirs = useTotal ? best.total! : best.price!;
  if (theirs >= mine) return null;
  const pct = Math.round((1 - theirs / mine) * 100);
  if (!demo && pct < CHEAPER_MIN_PERCENT) return null;
  const note = useTotal ? "" : " Item price only; shipping isn't known yet.";
  return {
    kind: "cheaper", missionId: i.missionId, type: "nudge_cheaper", offerId: best.id, price: theirs, rank: RANK.cheaper,
    title: `${short(i.title)}: ${money(mine - theirs)} cheaper elsewhere`,
    body: `Same product at ${best.retailer} for ${money(theirs)}, vs ${money(mine)} at ${saved.retailer} where you saved it (${pct}% less).${note}${sim(best)}`,
  };
}

function stockNudge(i: WishItem, demo: boolean): Nudge | null {
  const saved = savedOffer(i);
  if (!saved || saved.inStock !== false) return null;
  if (!demo && i.priority?.bucket !== "priority" && i.priority?.bucket !== "upcoming") return null;
  const alt = cheapestSame(i);
  if (!alt) return null;
  return {
    kind: "stock", missionId: i.missionId, type: "nudge_stock", offerId: alt.id, price: alt.total, rank: RANK.stock,
    title: `${short(i.title)} is sold out at ${saved.retailer}`,
    body: `The same product is in stock at ${alt.retailer} for ${totalText(alt)}.${sim(alt)}`,
  };
}

function alternativesNudge(i: WishItem, nowMs: number, demo: boolean): Nudge | null {
  if (!demo && nowMs - Date.parse(i.savedAt) > ALTERNATIVES_MAX_AGE_DAYS * DAY) return null;
  // Judged against where they saved it: when that price is known, only alternatives that cost less are news.
  const saved = savedOffer(i);
  const mine = saved?.total ?? saved?.price ?? null;
  const subs = i.offers.filter((o) => o.kind === "substitute" && o.inStock !== false);
  const cheaper = mine != null ? subs.filter((o) => (o.total ?? o.price) != null && (o.total ?? o.price)! < mine).sort((a, b) => (a.total ?? a.price)! - (b.total ?? b.price)!) : [];
  if (mine != null && !cheaper.length) return null;
  if (!subs.length) return null;
  const top = cheaper[0] ?? subs.filter((o) => o.total != null).sort((a, b) => a.total! - b.total!)[0] ?? subs[0]!;
  const vs = cheaper.length && saved ? `, vs ${money(mine!)} at ${saved.retailer} where you saved it` : "";
  const n = cheaper.length || subs.length;
  return {
    kind: "alternatives", missionId: i.missionId, type: "nudge_alternatives", offerId: null, price: null, rank: RANK.alternatives,
    title: cheaper.length
      ? `${short(i.title)}: ${n} alternative${n === 1 ? "" : "s"} for less`
      : `${short(i.title)}: I found ${n} alternative${n === 1 ? "" : "s"}`,
    body: `${cheaper.length ? "Lowest priced" : "For example"}: ${short(top.title)} at ${top.retailer}, ${totalText(top)}${vs}. They're on the item's page.${sim(top)}`,
  };
}

function staleNudge(i: WishItem, nowMs: number, demo: boolean): Nudge | null {
  if (i.priority?.deadline) return null;
  if (!demo && i.priority?.bucket === "priority") return null;
  const days = Math.floor((nowMs - Date.parse(i.savedAt)) / DAY);
  if (!demo && days < STALE_DAYS) return null;
  const ago = days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return {
    kind: "stale", missionId: i.missionId, type: "nudge_stale", offerId: null, price: null, rank: RANK.stale,
    title: `Still want ${short(i.title)}?`,
    body: `You saved it ${ago}. Tell me when you need it and I'll watch for the right moment, or say "remove it" and I'll take it off your list.`,
  };
}

/** Every trigger that currently applies, most important first. Pure. */
export function findNudges(ctx: AgentContext, nowMs: number, opts: FindOptions = {}): Nudge[] {
  const demo = !!opts.demo;
  const out: Nudge[] = [];
  for (const i of ctx.items) {
    for (const n of [deadlineNudge(i, nowMs, demo), cheaperNudge(i, demo), stockNudge(i, demo), alternativesNudge(i, nowMs, demo), staleNudge(i, nowMs, demo)]) if (n) out.push(n);
  }
  // Most important kind first; within a kind, the item saved most recently (ctx order) first.
  return out.sort((a, b) => a.rank - b.rank);
}

export interface SentRecord {
  missionId: string | null;
  createdAt: string;
  /** "<missionId>:<type>:<offerId>:<price>" */
  dedupeKey: string;
}

/** Proactive notifications (price lows, goal nudges, rule nudges, check-ins), not reminders the user set. */
export const isProactive = (r: SentRecord) => !r.dedupeKey.startsWith("memory:");

/**
 * Which nudge to send now, if any, given what was already sent. Pure.
 * Returns why nothing goes out, for logs and the /demo menu.
 */
export function pickNudge(nudges: Nudge[], sent: SentRecord[], nowMs: number): { nudge: Nudge | null; why: string } {
  const { date, hour } = budapest(nowMs);
  if (hour >= QUIET_FROM || hour < QUIET_TO) return { nudge: null, why: "quiet hours" };
  const proactive = sent.filter(isProactive);
  const today = proactive.filter((r) => budapest(Date.parse(r.createdAt)).date === date).length;
  if (today >= DAILY_CAP) return { nudge: null, why: "daily limit reached" };
  const keys = new Set(sent.map((r) => r.dedupeKey));
  const paused = new Set(proactive.filter((r) => r.missionId && nowMs - Date.parse(r.createdAt) < ITEM_PAUSE_HOURS * 3600_000).map((r) => r.missionId!));
  for (const n of nudges) {
    if (keys.has(`${n.missionId}:${n.type}:${n.offerId ?? "-"}:${n.price ?? "-"}`)) continue;
    if (paused.has(n.missionId)) continue;
    return { nudge: n, why: n.kind };
  }
  return { nudge: null, why: nudges.length ? "already told or item paused" : "nothing to report" };
}
