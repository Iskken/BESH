import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { runPrompt } from "../llm/run";
import { chatPrompt, type ChatInput } from "../llm/prompts/agent-chat";
import { CHAT_HISTORY_LIMIT, loadContext, cheapestSame, savedOffer, type AgentContext, type OfferFact, type WishItem } from "./context";
import { profileLines } from "./profile";
import { learnPreference, remember, setMemoryStatus } from "./memory";
import { setPriorityByUser } from "./priority";
import { applyUiAction } from "../ui/feed";
import { checkTemplate, offerIndex, renderTemplate } from "./render";
import { gateWrites, type Rejection } from "./gate";
import { logEvent } from "../log";

/** One chat turn with the agent (Telegram or web). The model decides what to remember; code applies it. */

export const MAX_HISTORY_MSG_CHARS = 500;
export const MAX_OFFERS_PER_ITEM_IN_CHAT = 6;

export function clipText(s: string, max: number): string {
  if (s.length <= max) return s;
  if (max <= 1) return "…".slice(0, Math.max(0, max));
  const head = s.slice(0, max - 1);
  if (/\s/.test(s[head.length] ?? "")) return head.trimEnd() + "…";
  const lastSpace = head.lastIndexOf(" ");
  const cut = lastSpace > 0 ? head.slice(0, lastSpace).trimEnd() : head;
  return (cut || head) + "…";
}

function selectOffersForChat(item: WishItem, saved: OfferFact | null, cheapest: OfferFact | null): OfferFact[] {
  const picked: OfferFact[] = [];
  const seen = new Set<string>();
  const add = (o: OfferFact | null) => {
    if (!o || seen.has(o.id) || picked.length >= MAX_OFFERS_PER_ITEM_IN_CHAT) return;
    seen.add(o.id);
    picked.push(o);
  };
  add(saved);
  add(cheapest);
  for (const o of item.offers) if (o.stats?.isNew60Low) add(o);
  for (const o of item.offers) if (o.kind === "same_product") add(o);
  for (const o of item.offers) add(o);
  return picked;
}

export function chatInput(ctx: AgentContext, message: string): ChatInput {
  const p = ctx.profile;
  const user: Record<string, unknown> = {};
  if (p) {
    if (p.name) user.name = p.name;
    if (p.persona) user.persona = p.persona;
    if (p.about) user.about = p.about;
    if (p.country) user.country = p.country;
    if (p.currency) user.currency = p.currency;
    if (p.monthlyBudget != null) user.monthlyBudget = p.monthlyBudget;
    if (p.statedPreferences.length) user.statedPreferences = p.statedPreferences;
    if (p.favoriteRetailers.length) user.favoriteRetailers = p.favoriteRetailers;
    if (p.savingGoals.length) user.savingGoals = p.savingGoals;
  }
  // What the agent has worked out about them from what they do (its own profile).
  if (ctx.agentProfile) {
    const learned = profileLines(ctx.agentProfile);
    if (learned.length) user.whatYouLearnedAboutThem = learned;
    if (ctx.agentProfile.openQuestion) user.youWouldLikeToKnow = ctx.agentProfile.openQuestion;
  }

  return {
    now: ctx.now.slice(0, 16) + "Z",
    language: ctx.language,
    user,
    message,
    items: ctx.items.map((i) => {
      const saved = savedOffer(i);
      const cheapest = cheapestSame(i);
      return {
        missionId: i.missionId,
        title: i.title,
        comment: i.comment,
        savedAt: i.savedAt.slice(0, 10),
        priority: i.priority ? `${i.priority.bucket}: ${i.priority.reason}` : "not sorted yet",
        savedOfferId: saved?.id ?? null,
        cheapestSameOfferId: cheapest && cheapest.id !== saved?.id ? cheapest.id : null,
        offers: selectOffersForChat(i, saved, cheapest).map((o) => ({
          id: o.id,
          kind: o.kind,
          title: clipText(o.title, 120),
          retailer: o.retailer,
          inStock: o.inStock,
          priceKnown: o.price != null,
          ...(o.condition !== "new" ? { condition: o.condition } : {}),
          ...(o.shipping != null ? { shippingKnown: true } : {}),
          ...(o.stats?.isNew60Low ? { isNew60Low: true } : {}),
          ...(o.stats?.isNew30Low ? { isNew30Low: true } : {}),
          ...(o.total != null && saved?.total != null && o.total < saved.total ? { cheaperThanSaved: true } : {}),
          ...(o.note ? { note: clipText(o.note, 140) } : {}),
        })),
      };
    }),
    memory: ctx.memory.map((m) => ({ id: m.id, kind: m.kind, content: m.content, remindAt: m.remindAt })),
    preferences: ctx.preferences.map((p) => `${p.direction} ${p.key}=${p.value} (${p.strength.toFixed(2)})`),
    history: ctx.history.slice(-CHAT_HISTORY_LIMIT).map((h) => ({ role: h.role, text: clipText(h.text, MAX_HISTORY_MSG_CHARS) })),
  };
}

export interface ChatResult {
  reply: string;
  remembered: string[];
  forgot: number;
  learned: string[];
  moved: string[];
  rejected: Rejection[];
  showItems: string[];
  removed: string[];
  edited: string[];
  fallbackUsed: boolean;
}

export async function chat(userId: string, message: string, channel: "telegram" | "web" = "telegram", telegramMessageId?: number): Promise<ChatResult> {
  const db = await getDb();
  const ctx = await loadContext(userId);
  const input = chatInput(ctx, message);
  const idx = offerIndex(ctx);
  const offerIds = new Set(idx.keys());
  const memIds = new Set(ctx.memory.map((m) => m.id));
  const missionIds = new Set(ctx.items.map((i) => i.missionId));
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel, role: "user", text: message, telegramMessageId: telegramMessageId ?? null, createdAt: nowIso() });

  const r = await runPrompt(chatPrompt, input, {
    fallback: () => ({ reply: "Sorry, I couldn't think that through just now. Try again in a moment?", showItems: [], remember: [], forget: [], completeReminders: [], preferences: [], priorities: [], removeItems: [], editItems: [] }),
    postCheck: (o) => checkTemplate(o.reply, offerIds),
  });

  // Allow-list gate: only writes that quote the user and meet the rules are saved.
  const recentUser = ctx.history.slice(-CHAT_HISTORY_LIMIT).filter((h) => h.role === "user").map((h) => h.text);
  const gate = gateWrites(r.output, {
    userTexts: [message, ...recentUser],
    nowMs: Date.now(),
    memoryIds: memIds,
    missionIds,
    wishlistTitles: ctx.items.map((i) => i.title),
  });
  if (gate.rejected.length) logEvent("agent.writes_rejected", { userId, rejected: gate.rejected });
  const o = gate.allowed;

  const remembered: string[] = [];
  for (const m of o.remember) {
    await remember(userId, { kind: m.kind, content: m.content.trim(), remindAt: m.remindAt ? new Date(m.remindAt).toISOString() : null, missionId: m.missionId, source: channel === "telegram" ? "telegram" : "action" });
    remembered.push(m.content.trim());
  }
  let forgot = 0;
  for (const id of o.forget) (await setMemoryStatus(id, "forgotten"), forgot++);
  for (const id of o.completeReminders) await setMemoryStatus(id, "done");
  const learned: string[] = [];
  for (const p of o.preferences) {
    await learnPreference(userId, { key: p.key, value: p.value, direction: p.direction, strength: p.strength, source: channel, note: p.evidence.slice(0, 200) });
    learned.push(`${p.direction} ${p.key}=${p.value}`);
  }
  const moved: string[] = [];
  for (const p of o.priorities) {
    await setPriorityByUser(p.missionId, p.bucket, p.reason || "Moved by you in chat.");
    moved.push(`${ctx.items.find((i) => i.missionId === p.missionId)?.title ?? p.missionId} → ${p.bucket}`);
  }


  // Wishlist edits the user asked for.
  const removed: string[] = [];
  for (const r of o.removeItems) {
    await applyUiAction(userId, { action: "remove", id: r.missionId });
    removed.push(ctx.items.find((i) => i.missionId === r.missionId)?.title ?? r.missionId);
  }
  const edited: string[] = [];
  for (const e of o.editItems) {
    if (e.title != null) await applyUiAction(userId, { action: "rename", id: e.missionId, title: e.title });
    if (e.note != null) await applyUiAction(userId, { action: "note", id: e.missionId, note: e.note });
    if (e.deadline != null) await applyUiAction(userId, { action: "deadline", id: e.missionId, deadline: e.deadline });
    edited.push(ctx.items.find((i) => i.missionId === e.missionId)?.title ?? e.missionId);
  }

  let reply = renderTemplate(o.reply, idx);
  // The model may have said it saved something the gate blocked: say so plainly.
  if (gate.rejected.length) reply += `\n\n(Not saved: ${gate.rejected.map((x) => `${x.what.replace(/^\w+: /, "")} — ${friendly(x.why)}`).join("; ")}.)`;
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel, role: "agent", text: reply, telegramMessageId: null, createdAt: nowIso() });
  return { reply, removed, edited, showItems: [...new Set(r.output.showItems.filter((id) => missionIds.has(id)))].slice(0, 4), remembered, forgot, learned, moved, rejected: gate.rejected, fallbackUsed: r.fallbackUsed };
}

function friendly(why: string): string {
  if (why.includes("concrete detail")) return "tell me what kind, plus a size, use, budget or deadline";
  if (why.includes("without a time")) return "tell me when to remind you";
  if (why.includes("past or over")) return "that time doesn't work";
  return "I couldn't tie it to what you wrote";
}
