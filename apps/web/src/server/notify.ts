import { and, desc, eq } from "drizzle-orm";
import { format, formatTotal, huf, isComplete, type NotificationView } from "@lurk/shared";
import { getDb, schema } from "./db";
import { loadOffers } from "./providers/fixture";
import type { RankingRecord } from "./pipeline/mission";
import { getSetting } from "./settings";
import { newId, nowIso } from "./ids";
import { logEvent } from "./log";

/** Notification policy (architecture §6.6). All text and money are built in code, never by the LLM. */

export const PRICE_DROP_MIN_PERCENT = 10;

export function dedupeKey(missionId: string, type: string, offerId: string | null, price: number | null): string {
  return `${missionId}:${type}:${offerId ?? "-"}:${price ?? "-"}`;
}

export function telegramConfigured(): boolean {
  return !!process.env.TELEGRAM_BOT_TOKEN?.trim() && !!process.env.TELEGRAM_CHAT_ID?.trim();
}

export function telegramEnabled(): boolean {
  return telegramConfigured() && getSetting("telegram_enabled") !== "off";
}

async function sendTelegram(text: string): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Create one in-app notification per (dedupe key), plus one Telegram message when enabled.
 * Returns false when deduped or the mission is paused/done.
 */
export async function createNotification(n: { missionId: string; type: string; offerId: string | null; price: number | null; title: string; body: string }): Promise<boolean> {
  const db = getDb();
  const mission = db.select().from(schema.missions).where(eq(schema.missions.id, n.missionId)).get();
  if (!mission || mission.state === "paused" || mission.state === "done") return false;
  const key = dedupeKey(n.missionId, n.type, n.offerId, n.price);
  const inserted = db
    .insert(schema.notifications)
    .values({ id: newId("ntf"), missionId: n.missionId, dedupeKey: key, channel: "in_app", title: n.title, body: n.body, state: "sent", offerId: n.offerId, price: n.price, createdAt: nowIso(), sentAt: nowIso() })
    .onConflictDoNothing()
    .run();
  if (inserted.changes === 0) return false;
  logEvent("notification.created", { missionId: n.missionId, type: n.type });
  if (telegramEnabled()) {
    const id = newId("ntf");
    db.insert(schema.notifications)
      .values({ id, missionId: n.missionId, dedupeKey: `${key}:telegram`, channel: "telegram", title: n.title, body: n.body, state: "queued", offerId: n.offerId, price: n.price, createdAt: nowIso() })
      .onConflictDoNothing()
      .run();
    const ok = await sendTelegram(`${n.title}\n\n${n.body}\n\nhttp://localhost:3000/missions/${n.missionId}`);
    db.update(schema.notifications).set({ state: ok ? "sent" : "failed", sentAt: ok ? nowIso() : null }).where(eq(schema.notifications.id, id)).run();
  }
  return true;
}

function missionContext(missionId: string) {
  const db = getDb();
  const m = db.select().from(schema.missions).where(eq(schema.missions.id, missionId)).get();
  const c = m && db.select().from(schema.captures).where(eq(schema.captures.id, m.captureId)).get();
  return m && c ? { m, c } : null;
}

const reasonOf = (comment: string | null) => (comment ? ` because “${comment.split("\n")[0].slice(0, 120)}”` : "");

/** After a recommendation is written: notify on a new substitute/consolidate, or on entering needs_input. */
export async function notifyForRecommendation(missionId: string, recommendationId: string): Promise<void> {
  const db = getDb();
  const ctx = missionContext(missionId);
  if (!ctx) return;
  const rec = db.select().from(schema.recommendations).where(eq(schema.recommendations.id, recommendationId)).get();
  if (!rec) return;
  const saved = ctx.c.price == null ? "an unknown price" : format(huf(ctx.c.price));

  if (rec.type === "clarify") {
    const q = (ctx.m.intent as { clarifyingQuestion?: string | null } | null)?.clarifyingQuestion ?? "We need one detail.";
    await createNotification({ missionId, type: "needs_input", offerId: null, price: null, title: `Quick question about ${ctx.c.title}`, body: q });
    return;
  }
  if ((rec.type === "substitute" || rec.type === "consolidate") && rec.primaryOfferId) {
    const o = loadOffers([rec.primaryOfferId])[0];
    if (!o) return;
    const sim = o.observationSource === "simulated" ? " (simulated price change)" : "";
    const ph = o.source === "placeholder" ? "[PLACEHOLDER DATA] " : "";
    const body =
      rec.type === "substitute"
        ? `${ph}You saved ${ctx.c.title} at ${saved}${reasonOf(ctx.c.rawComment)}. ${o.title} at ${formatTotal(o.total)}${sim} meets what you said you need. Trade-offs are listed in the app. Prefer the cheaper option?`
        : `${ph}${o.title} at ${formatTotal(o.total)}${sim} now covers this mission together with others on your list.`;
    await createNotification({
      missionId,
      type: rec.type,
      offerId: o.id,
      price: o.total.known.amount,
      title: rec.type === "substitute" ? `A cheaper option for ${ctx.c.title}` : `Combined plan for ${ctx.c.title}`,
      body,
    });
  }
}

/** Cheapest suitable exact match with a complete total, from the mission's latest recommendation. */
export function cheapestExact(missionId: string): { offerId: string; amount: number } | null {
  const rec = getDb().select().from(schema.recommendations).where(eq(schema.recommendations.missionId, missionId)).orderBy(desc(schema.recommendations.createdAt)).get();
  const rk = rec?.ranking as unknown as RankingRecord | undefined;
  const ids = (rk?.candidates ?? []).filter((c) => c.exact && c.fit !== "unsuitable").map((c) => c.offerId);
  const offers = loadOffers(ids).filter((o) => isComplete(o.total) && o.inStock !== false);
  offers.sort((a, b) => a.total.known.amount - b.total.known.amount);
  return offers[0] ? { offerId: offers[0].id, amount: offers[0].total.known.amount } : null;
}

/** Baseline for the price-drop rule: last notified price for this mission, else the current cheapest exact total, else the saved price. */
export function priceDropBaseline(missionId: string): number | null {
  const last = getDb()
    .select()
    .from(schema.notifications)
    .where(and(eq(schema.notifications.missionId, missionId), eq(schema.notifications.channel, "in_app")))
    .orderBy(desc(schema.notifications.createdAt))
    .all()
    .find((n) => n.dedupeKey.includes(":price_drop:") && n.price != null);
  if (last?.price != null) return last.price;
  const cur = cheapestExact(missionId);
  if (cur) return cur.amount;
  return missionContext(missionId)?.c.price ?? null;
}

/** Price-drop rule: an exact match is now ≥10% cheaper than the baseline captured before the change. */
export async function notifyPriceDrop(missionId: string, baseline: number | null): Promise<boolean> {
  if (baseline == null || baseline <= 0) return false;
  const now = cheapestExact(missionId);
  if (!now) return false;
  if ((baseline - now.amount) * 100 < PRICE_DROP_MIN_PERCENT * baseline) return false;
  const ctx = missionContext(missionId);
  if (!ctx) return false;
  const o = loadOffers([now.offerId])[0];
  const sim = o?.observationSource === "simulated" ? " This price change is simulated." : "";
  return createNotification({
    missionId,
    type: "price_drop",
    offerId: now.offerId,
    price: now.amount,
    title: `Price drop: ${ctx.c.title}`,
    body: `${o?.source === "placeholder" ? "[PLACEHOLDER DATA] " : ""}The same product is now ${format(huf(now.amount))} delivered at ${o?.retailer ?? "a retailer"}, down from ${format(huf(baseline))}.${sim}`,
  });
}

export function listNotifications(): NotificationView[] {
  return getDb()
    .select()
    .from(schema.notifications)
    .orderBy(desc(schema.notifications.createdAt))
    .all()
    .map((n) => ({ id: n.id, missionId: n.missionId, channel: n.channel, title: n.title, body: n.body, state: n.state, createdAt: n.createdAt }));
}
