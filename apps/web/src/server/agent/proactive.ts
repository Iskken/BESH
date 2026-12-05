import { and, eq, isNotNull, lte } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { logEvent } from "../log";
import { createNotification, sendTelegram, telegramEnabled } from "../notify";
import { telegramChatFor } from "../user";
import { loadContext, savedOffer, type AgentContext } from "./context";
import { money } from "./render";
import { prioritize } from "./priority";

/** Cut at a word boundary with an ellipsis, so a clipped "30k" never reads as a different number. */
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);

/** Proactive checks, run by the bot's timer or `pnpm agent:tick`. All numbers and text are built in code. */

/**
 * Price lows: the saved listing or the identical product elsewhere hits its lowest price in 60 days
 * (in stock, total fully known). "someday" items are only flagged when the drop is at least 10% below the 60-day high.
 */
export async function checkPriceLows(ctx: AgentContext, skip: ReadonlySet<string> = new Set()): Promise<number> {
  let sent = 0;
  for (const item of ctx.items) {
    if (skip.has(item.missionId)) continue;
    const saved = savedOffer(item);
    // One alert per item: the cheapest identical offer that just hit its 60-day low.
    const o = item.offers
      .filter((x) => x.kind !== "substitute" && x.stats?.isNew60Low && x.inStock !== false && x.total != null)
      .sort((a, b) => a.total! - b.total!)[0];
    {
      if (!o || !o.stats || o.total == null) continue;
      const dropPct = Math.round((1 - o.stats.current / o.stats.high60) * 100);
      if (item.priority?.bucket === "someday" && dropPct < 10) continue;
      const where = o.kind === "saved" ? `at ${o.retailer}` : `at ${o.retailer} (same product, different shop)`;
      const vsSaved = o.kind !== "saved" && saved?.total != null && o.total < saved.total ? ` That's ${money(saved.total - o.total)} less than where you saved it.` : "";
      const why = item.comment ? ` You saved it because: "${clip(item.comment, 160)}"` : "";
      const sim = o.simulated ? " (Simulated price history.)" : "";
      const ok = await createNotification({
        missionId: item.missionId,
        type: "price_low_60",
        offerId: o.id,
        price: o.total,
        title: `${item.title}: lowest price in 60 days`,
        body: `${money(o.total)} incl. shipping ${where}, ${dropPct}% below its 60-day high.${vsSaved}${why}${sim}`,
      });
      if (ok) sent++;
    }
  }
  return sent;
}

/** Due reminders from memory → Telegram + in-app, then marked done. */
export async function sendDueReminders(userId: string, nowIsoStr = nowIso()): Promise<number> {
  const db = await getDb();
  const due = await db
    .select()
    .from(schema.userMemory)
    .where(and(eq(schema.userMemory.userId, userId), eq(schema.userMemory.status, "active"), isNotNull(schema.userMemory.remindAt), lte(schema.userMemory.remindAt, nowIsoStr)));
  for (const m of due) {
    const title = "Reminder from Lurk";
    const body = m.content;
    await db.insert(schema.notifications).values({
      id: newId("ntf"), userId, missionId: m.missionId, dedupeKey: `memory:${m.id}`, channel: "in_app", title, body,
      state: "sent", offerId: null, price: null, createdAt: nowIso(), sentAt: nowIso(),
    }).onConflictDoNothing();
    const chatId = await telegramChatFor(userId);
    if (chatId && (await telegramEnabled())) await sendTelegram(`⏰ ${body}`, chatId);
    await db.update(schema.userMemory).set({ status: "done", updatedAt: nowIso() }).where(eq(schema.userMemory.id, m.id));
    logEvent("agent.reminder_sent", { memoryId: m.id });
  }
  return due.length;
}

/**
 * Goals from memory meet the wishlist: a remembered goal ("winter clothes") whose words match an item
 * that just hit a 60-day low gets a nudge that ties the two together. Simple word overlap; no LLM.
 */
export async function checkGoalMatches(ctx: AgentContext): Promise<{ sent: number; missionIds: Set<string> }> {
  const missionIds = new Set<string>();
  const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));
  let sent = 0;
  for (const g of ctx.memory.filter((m) => m.kind === "goal")) {
    const gw = words(g.content);
    for (const item of ctx.items) {
      const iw = words(`${item.title} ${item.category ?? ""} ${item.comment ?? ""}`);
      if (![...gw].some((w) => iw.has(w))) continue;
      missionIds.add(item.missionId);
      const low = item.offers.find((o) => o.kind !== "substitute" && o.stats?.isNew60Low && o.total != null && o.inStock !== false);
      if (!low) continue;
      const ok = await createNotification({
        missionId: item.missionId,
        type: `goal:${g.id}`,
        offerId: low.id,
        price: low.total,
        title: `About your goal: ${g.content.slice(0, 60)}`,
        body: `${item.title} is at its lowest price in 60 days: ${money(low.total!)} incl. shipping at ${low.retailer}.${low.simulated ? " (Simulated price history.)" : ""}`,
      });
      if (ok) sent++;
    }
  }
  return { sent, missionIds };
}

export async function tick(userId: string): Promise<{ priceLows: number; reminders: number; goalNudges: number; sorted: number }> {
  let ctx = await loadContext(userId);
  // New incoming products (saved with the extension since the last check) get a priority first.
  const unsorted = ctx.items.filter((i) => !i.priority).length;
  if (unsorted) {
    await prioritize(ctx);
    ctx = await loadContext(userId);
  }
  // Goal nudges first: an item tied to a remembered goal gets that message instead of a plain price alert.
  const goals = await checkGoalMatches(ctx);
  const priceLows = await checkPriceLows(ctx, goals.missionIds);
  const goalNudges = goals.sent;
  const reminders = await sendDueReminders(userId);
  return { priceLows, reminders, goalNudges, sorted: unsorted };
}

/** Proactive checks for every user. */
export async function tickAll(): Promise<Record<string, Awaited<ReturnType<typeof tick>>>> {
  const db = await getDb();
  const out: Record<string, Awaited<ReturnType<typeof tick>>> = {};
  for (const u of await db.select().from(schema.users)) if (!u.archivedAt) out[u.id] = await tick(u.id);
  return out;
}
