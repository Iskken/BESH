import { and, eq, isNotNull, lte } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { logEvent } from "../log";
import { createNotification, sendTelegram, telegramEnabled } from "../notify";
import { telegramChatFor } from "../user";
import { cheapestSame, loadContext, savedOffer, type AgentContext } from "./context";
import { checkTemplate, money, offerIndex, renderTemplate } from "./render";
import { runPrompt } from "../llm/run";
import { checkinPrompt, type CheckinInput } from "../llm/prompts/agent-checkin";
import { prioritize } from "./priority";
import { budapest, DAILY_CAP, findNudges, isProactive, pickNudge, QUIET_FROM, QUIET_TO, type Nudge, type NudgeKind, type SentRecord } from "./nudges";
import { buildProfile, profileLines } from "./profile";
import { buildPlan } from "./plan";

/** Cut at a word boundary with an ellipsis, so a clipped "30k" never reads as a different number. */
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);

/** Proactive checks, run by the bot's timer or `pnpm agent:tick`. All numbers and text are built in code. */

/**
 * Price lows: the saved listing or the identical product elsewhere hits its lowest price in 60 days
 * (in stock, total fully known). "later" items are only flagged when the drop is at least 10% below the 60-day high.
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
      if (item.priority?.bucket === "later" && dropPct < 10) continue;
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

export async function tick(userId: string): Promise<{ priceLows: number; reminders: number; goalNudges: number; sorted: number; checkin: boolean; nudge: string | null; profile: boolean; plan: boolean; planSent: number }> {
  // First, update what the agent knows about the user from what they did since the last look.
  const prof = await buildProfile(userId).catch((e) => (logEvent("agent.profile_failed", { userId, error: String(e).slice(0, 200) }), { rebuilt: false }));
  let ctx = await loadContext(userId);
  // New incoming products (saved with the extension since the last check) get a priority first. When the profile
  // changed, the agent re-sorts everything it sorted itself (never what the user moved) in its light.
  const unsorted = ctx.items.filter((i) => !i.priority).length;
  const resort = prof.rebuilt && ctx.items.some((i) => i.priority?.setBy === "agent" && i.comment?.trim());
  if (unsorted || resort) {
    await prioritize(ctx, resort ? "all" : "new");
    ctx = await loadContext(userId);
  }
  // The purchasing plan across all items (rebuilt only when something changed); new buy-now / better-option
  // decisions are sent from there, within the same daily limit.
  const plan = await buildPlan(userId).catch((e) => (logEvent("agent.plan_failed", { userId, error: String(e).slice(0, 200) }), { rebuilt: false, sent: 0 }));
  // Reminders go out at the time the user asked for. Everything else respects quiet hours and the daily limit.
  const reminders = await sendDueReminders(userId);
  const sent = await sentRecords(userId);
  const nowMs = Date.now();
  const { hour, date } = budapest(nowMs);
  const quiet = hour >= QUIET_FROM || hour < QUIET_TO;
  const capped = sent.filter((r) => isProactive(r) && budapest(Date.parse(r.createdAt)).date === date).length >= DAILY_CAP;
  let priceLows = 0;
  let goalNudges = 0;
  if (!quiet && !capped) {
    // Goal nudges first: an item tied to a remembered goal gets that message instead of a plain price alert.
    const goals = await checkGoalMatches(ctx);
    priceLows = await checkPriceLows(ctx, goals.missionIds);
    goalNudges = goals.sent;
  }
  // Rule-based nudges (deadline, cheaper elsewhere, stock, alternatives, still want it?): at most one per run.
  const pick = pickNudge(findNudges(ctx, nowMs), await sentRecords(userId), nowMs);
  const nudge = pick.nudge ? await sendNudge(userId, pick.nudge) : false;
  return { priceLows, reminders, goalNudges, sorted: unsorted, checkin: nudge, nudge: pick.nudge?.kind ?? null, profile: prof.rebuilt, plan: plan.rebuilt, planSent: plan.sent };
}

/** Everything already sent to this user in-app (the Telegram copy has the same key + ":telegram"). */
async function sentRecords(userId: string): Promise<SentRecord[]> {
  const db = await getDb();
  return (await db.select().from(schema.notifications).where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.channel, "in_app"))))
    .map((n) => ({ missionId: n.missionId, createdAt: n.createdAt, dedupeKey: n.dedupeKey }));
}

/** In-app + Telegram (via createNotification), and into the chat so the agent knows what it said and the user can reply. */
async function sendNudge(userId: string, n: Nudge, typeSuffix = ""): Promise<boolean> {
  const ok = await createNotification({ missionId: n.missionId, type: n.type + typeSuffix, offerId: n.offerId, price: n.price, title: n.title, body: n.body });
  if (!ok) return false;
  const db = await getDb();
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel: "telegram", role: "agent", text: `${n.title}\n\n${n.body}`, telegramMessageId: null, createdAt: nowIso() });
  logEvent("agent.nudge", { userId, kind: n.kind, missionId: n.missionId });
  return true;
}

export const DEMO_LABEL: Record<NudgeKind, string> = {
  deadline: "Buy-before date is coming up",
  cheaper: "Same product is cheaper elsewhere",
  stock: "Sold out where saved, in stock elsewhere",
  alternatives: "Alternatives found",
  stale: "Still want it?",
};

/** What each demo trigger needs when no item fits, so the presenter knows what to set up. */
const DEMO_NEEDS: Record<NudgeKind, string> = {
  deadline: "Set a Buy before date on any item first (on the website), then try again.",
  cheaper: "No item has the same product cheaper at another shop yet. Wait for the store search to finish on an item, or use Simulate on the admin page.",
  stock: "No saved listing is out of stock right now.",
  alternatives: "No item has alternatives yet. Open an item and wait for the store search to finish.",
  stale: "The wishlist is empty.",
};

/**
 * Demo: send one trigger now, skipping quiet hours, the daily limit and the per-item pause, with relaxed time
 * thresholds. The message itself uses the item's real data, like the automatic one.
 */
export async function demoNudge(userId: string, kind: NudgeKind | "auto"): Promise<{ sent: boolean; message: string }> {
  const ctx = await loadContext(userId);
  const nowMs = Date.now();
  if (kind === "auto") {
    // What the agent would send right now on its own (respects all rules).
    const pick = pickNudge(findNudges(ctx, nowMs), await sentRecords(userId), nowMs);
    if (!pick.nudge) return { sent: false, message: `Nothing to send right now (${pick.why}).` };
    return { sent: await sendNudge(userId, pick.nudge), message: `Sent: ${DEMO_LABEL[pick.nudge.kind]}` };
  }
  const n = findNudges(ctx, nowMs, { demo: true }).find((x) => x.kind === kind);
  if (!n) return { sent: false, message: DEMO_NEEDS[kind] };
  const ok = await sendNudge(userId, n, `:demo:${nowMs}`);
  return { sent: ok, message: ok ? `Sent: ${DEMO_LABEL[kind]} (${n.title})` : "That item is paused or done, so nothing was sent." };
}

/** Proactive checks for every user. */
export async function tickAll(): Promise<Record<string, Awaited<ReturnType<typeof tick>>>> {
  const db = await getDb();
  const out: Record<string, Awaited<ReturnType<typeof tick>>> = {};
  for (const u of await db.select().from(schema.users)) if (!u.archivedAt) out[u.id] = await tick(u.id);
  return out;
}

/* ───── Free-form check-in (manual /checkin only; the timer uses the rule-based nudges above) ───── */

const CHECKIN_EVERY_MIN = Number(process.env.AGENT_CHECKIN_MINUTES ?? 120);

/**
 * Let the agent look over the user's list and decide whether a message is worth sending now.
 * Runs at most once per AGENT_CHECKIN_MINUTES per user (default 120) unless forced (/checkin).
 * Text comes from the model with price placeholders filled in code; anything with a model-written price is dropped.
 */
export async function checkIn(userId: string, opts: { force?: boolean } = {}): Promise<{ sent: boolean; why: string; message?: string }> {
  const db = await getDb();
  const key = `agent_checkin_at:${userId}`;
  const [last] = await db.select().from(schema.settings).where(eq(schema.settings.key, key)).limit(1);
  if (!opts.force && last && Date.now() - Date.parse(last.value) < CHECKIN_EVERY_MIN * 60_000) return { sent: false, why: "too soon" };
  const stamp = nowIso();
  await db.insert(schema.settings).values({ key, value: stamp }).onConflictDoUpdate({ target: schema.settings.key, set: { value: stamp } });

  const ctx = await loadContext(userId);
  if (!ctx.items.length && !ctx.memory.length) return { sent: false, why: "nothing to look at" };
  const since = Date.now() - 48 * 3600_000;
  const recent = (await db.select().from(schema.notifications).where(eq(schema.notifications.userId, userId)))
    .filter((n) => n.channel === "in_app" && Date.parse(n.createdAt) >= since)
    .map((n) => ({ title: n.title, body: n.body, at: n.createdAt }));
  const idx = offerIndex(ctx);
  const missionIds = new Set(ctx.items.map((i) => i.missionId));
  const input: CheckinInput = {
    now: ctx.now,
    userName: ctx.userName,
    language: ctx.language,
    items: ctx.items.map((i) => {
      const saved = savedOffer(i);
      const cheapest = cheapestSame(i);
      return {
        missionId: i.missionId,
        title: i.title,
        comment: i.comment,
        section: i.priority?.bucket ?? "unsorted",
        reason: i.priority?.reason ?? null,
        deadline: i.priority?.deadline ?? null,
        daysSinceSaved: Math.floor((Date.now() - Date.parse(i.savedAt)) / 86_400_000),
        savedOfferId: saved?.id ?? null,
        cheaperSameOfferId: cheapest && cheapest.id !== saved?.id && cheapest.total != null && saved?.total != null && cheapest.total < saved.total ? cheapest.id : null,
        atSixtyDayLow: i.offers.filter((o) => o.kind !== "substitute" && o.stats?.isNew60Low).map((o) => o.id),
        substitutes: i.offers.filter((o) => o.kind === "substitute").map((o) => ({ id: o.id, title: o.title })),
      };
    }),
    memory: ctx.memory.map((m) => ({ kind: m.kind, content: m.content, remindAt: m.remindAt })),
    preferences: ctx.preferences.map((p) => `${p.direction} ${p.key}=${p.value}`),
    profile: profileLines(ctx.agentProfile),
    openQuestion: ctx.agentProfile?.openQuestion ?? null,
    recentNotifications: recent,
    recentChat: ctx.history.slice(-6).map((h) => ({ role: h.role, text: h.text })),
  };
  const r = await runPrompt(checkinPrompt, input, {
    fallback: () => ({ send: false, message: "", missionId: null, why: "AI unavailable" }),
    postCheck: (o) => (o.send ? checkTemplate(o.message, new Set(idx.keys())) : null) ?? (o.missionId && !missionIds.has(o.missionId) ? "unknown missionId" : null),
  });
  const o = r.output;
  logEvent("agent.checkin", { userId, send: o.send, why: o.why });
  if (!o.send || !o.message.trim()) return { sent: false, why: o.why };

  const message = renderTemplate(o.message.trim(), idx);
  const title = "A note from your Lurk agent";
  await db.insert(schema.notifications).values({
    id: newId("ntf"), userId, missionId: o.missionId, dedupeKey: `checkin:${userId}:${stamp}`, channel: "in_app",
    title, body: message, state: "sent", offerId: null, price: null, createdAt: nowIso(), sentAt: nowIso(),
  });
  // Keep it in the conversation so the agent knows what it said and the user can reply.
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel: "telegram", role: "agent", text: message, telegramMessageId: null, createdAt: nowIso() });
  const chatId = await telegramChatFor(userId);
  if (chatId && (await telegramEnabled())) await sendTelegram(`💬 ${message}`, chatId);
  return { sent: true, why: o.why, message };
}
