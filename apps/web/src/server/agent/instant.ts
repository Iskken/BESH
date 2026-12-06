import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { logEvent } from "../log";
import { createNotification } from "../notify";
import { loadContext, savedOffer, type AgentContext } from "./context";
import { budapest, findNudges, type Nudge } from "./nudges";
import { money } from "./render";

/**
 * Messages that answer something the user just did, sent right away (no timer, no quiet hours, not capped):
 *   - budget: a newly saved item costs ≥ BUDGET_SHARE_PERCENT of the monthly budget on the profile
 *   - research: the store search for an item finished and found the same product cheaper, or alternatives
 * All numbers come from data and are computed here. Money is whole HUF; unknown prices are left out, never 0.
 */

export const BUDGET_SHARE_PERCENT = 25;

export interface BudgetFacts {
  itemTitle: string;
  price: number;
  budget: number;
  /** Other wishlist items with a known price (distinct products, not alternatives). */
  otherTotal: number;
  otherCount: number;
  unknownCount: number;
  /** Paid this calendar month (Budapest) for items marked as bought. */
  spentThisMonth: number;
}

const short = (s: string, n = 60) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);

/** The budget warning, or null when the item is under the threshold. Pure. */
export function budgetMessage(f: BudgetFacts): { title: string; body: string } | null {
  if (f.budget <= 0) return null;
  if (f.price * 100 < BUDGET_SHARE_PERCENT * f.budget) return null;
  const pct = Math.round((f.price / f.budget) * 100);
  const lines: string[] = [`It costs ${money(f.price)}, ${pct}% of your ${money(f.budget)} monthly budget.`];
  if (f.spentThisMonth > 0) {
    const left = f.budget - f.spentThisMonth;
    lines.push(left > 0 ? `You've spent ${money(f.spentThisMonth)} this month, so ${money(left)} is left.` : `You've already spent ${money(f.spentThisMonth)} this month, over the budget.`);
  }
  if (f.otherCount > 0) {
    const all = f.otherTotal + f.price;
    lines.push(`With the ${f.otherCount} other item${f.otherCount === 1 ? "" : "s"} on your list, that's ${money(all)} in total${f.unknownCount ? ` (plus ${f.unknownCount} without a known price)` : ""}.`);
  }
  lines.push(pct >= 100 ? "That's more than a whole month's budget. Is it a need, or could it wait?" : "Is it a need or a want? If it can wait, I'll watch the price and look for cheaper options.");
  return { title: `Heads up: ${short(f.itemTitle)} is a big one`, body: lines.join(" ") };
}

async function send(userId: string, missionId: string, type: string, offerId: string | null, price: number | null, title: string, body: string, kind: string): Promise<boolean> {
  const ok = await createNotification({ missionId, type, offerId, price, title, body });
  if (!ok) return false;
  const db = await getDb();
  // Into the conversation too, so the agent knows what it said and the user can reply.
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel: "telegram", role: "agent", text: `${title}\n\n${body}`, telegramMessageId: null, createdAt: nowIso() });
  logEvent("agent.instant", { userId, missionId, kind });
  return true;
}

async function budgetFacts(ctx: AgentContext, missionId: string): Promise<BudgetFacts | null> {
  const budget = ctx.profile.monthlyBudget;
  // The budget is compared with forint prices only.
  if (budget == null || budget <= 0 || (ctx.profile.currency && ctx.profile.currency !== "HUF")) return null;
  const item = ctx.items.find((i) => i.missionId === missionId);
  const price = item ? savedOffer(item)?.price ?? null : null;
  if (!item || price == null) return null;
  const others = ctx.items.filter((i) => i.missionId !== missionId).map((i) => savedOffer(i)?.price ?? null);
  const db = await getDb();
  const month = budapest(Date.now()).date.slice(0, 7);
  const bought = await db.select().from(schema.missions).where(and(eq(schema.missions.userId, ctx.userId), eq(schema.missions.state, "done"), eq(schema.missions.resolution, "bought")));
  const spentThisMonth = bought.filter((m) => m.paidAmount != null && budapest(Date.parse(m.updatedAt)).date.startsWith(month)).reduce((s, m) => s + m.paidAmount!, 0);
  return {
    itemTitle: item.title, price, budget,
    otherTotal: others.reduce<number>((s, p) => s + (p ?? 0), 0),
    otherCount: others.filter((p) => p != null).length,
    unknownCount: others.filter((p) => p == null).length,
    spentThisMonth,
  };
}

/** Right after an item is saved (extension, Telegram link, website). Never throws. */
export async function onItemSaved(userId: string, missionId: string): Promise<boolean> {
  try {
    const ctx = await loadContext(userId);
    const facts = await budgetFacts(ctx, missionId);
    const msg = facts && budgetMessage(facts);
    if (!msg) return false;
    return await send(userId, missionId, "instant_budget", null, facts!.price, msg.title, msg.body, "budget");
  } catch (e) {
    logEvent("agent.instant_failed", { missionId, error: (e as Error).message.slice(0, 200) });
    return false;
  }
}

/**
 * After the store search for an item finishes: tell the user what it found, once per item.
 * Same product cheaper (any saving) beats alternatives. Uses the nudge's own type, so the timer won't repeat it.
 */
export async function onResearchDone(missionId: string): Promise<boolean> {
  try {
    const db = await getDb();
    const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).limit(1);
    if (!m) return false;
    const told = await db.select().from(schema.notifications).where(and(eq(schema.notifications.missionId, missionId), eq(schema.notifications.channel, "in_app")));
    // Once per item: a cheaper-offer or alternatives message already went out (from here or the timer).
    if (told.some((n) => /:nudge_(?:cheaper|alternatives)/.test(n.dedupeKey))) return false;
    const ctx = await loadContext(m.userId);
    // Demo thresholds = any saving, any age: the user just saved it and is waiting for the result.
    const found = findNudges({ ...ctx, items: ctx.items.filter((i) => i.missionId === missionId) }, Date.now(), { demo: true });
    const n: Nudge | undefined = found.find((x) => x.kind === "cheaper") ?? found.find((x) => x.kind === "alternatives");
    if (!n) return false;
    return await send(m.userId, missionId, n.type, n.offerId, n.price, n.title, n.body, `research:${n.kind}`);
  } catch (e) {
    logEvent("agent.instant_failed", { missionId, error: (e as Error).message.slice(0, 200) });
    return false;
  }
}
