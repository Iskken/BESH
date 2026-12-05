import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { runPrompt } from "../llm/run";
import { chatPrompt, type ChatInput } from "../llm/prompts/agent-chat";
import { loadContext, cheapestSame, savedOffer, type AgentContext } from "./context";
import { learnPreference, remember, setMemoryStatus } from "./memory";
import { prioritize, setPriorityByUser } from "./priority";
import { checkTemplate, offerIndex, renderTemplate } from "./render";

/** One chat turn with the agent (Telegram or web). The model decides what to remember; code applies it. */

export function chatInput(ctx: AgentContext, message: string): ChatInput {
  return {
    now: ctx.now,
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
        offers: i.offers.map((o) => ({
          id: o.id,
          kind: o.kind,
          title: o.title,
          retailer: o.retailer,
          condition: o.condition,
          inStock: o.inStock,
          priceKnown: o.price != null,
          shippingKnown: o.shipping != null,
          isNew60Low: o.stats?.isNew60Low ?? false,
          isNew30Low: o.stats?.isNew30Low ?? false,
          cheaperThanSaved: o.total != null && saved?.total != null ? o.total < saved.total : null,
          note: o.note,
        })),
      };
    }),
    memory: ctx.memory.map((m) => ({ id: m.id, kind: m.kind, content: m.content, remindAt: m.remindAt })),
    preferences: ctx.preferences.map((p) => `${p.direction} ${p.key}=${p.value} (${p.strength.toFixed(2)})`),
    history: ctx.history.slice(-12).map((h) => ({ role: h.role, text: h.text })),
  };
}

export interface ChatResult {
  reply: string;
  remembered: string[];
  forgot: number;
  learned: string[];
  moved: string[];
  added: string[];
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
    fallback: () => ({ reply: "Sorry, I couldn't think that through just now. Try again in a moment?", remember: [], forget: [], completeReminders: [], preferences: [], priorities: [], addItems: [] }),
    postCheck: (o) => {
      const t = checkTemplate(o.reply, offerIds);
      if (t) return t;
      if (o.remember.some((x) => x.missionId && !missionIds.has(x.missionId))) return "unknown missionId in remember";
      if (o.remember.some((x) => x.remindAt && Number.isNaN(Date.parse(x.remindAt)))) return "bad remindAt";
      if (o.priorities.some((x) => !missionIds.has(x.missionId))) return "unknown missionId in priorities";
      return null;
    },
  });
  const o = r.output;
  const remembered: string[] = [];
  for (const m of o.remember) {
    if (!m.content.trim()) continue;
    await remember(userId, { kind: m.kind, content: m.content.trim(), remindAt: m.remindAt ? new Date(m.remindAt).toISOString() : null, missionId: m.missionId, source: channel === "telegram" ? "telegram" : "action" });
    remembered.push(m.content.trim());
  }
  let forgot = 0;
  for (const id of o.forget) if (memIds.has(id)) (await setMemoryStatus(id, "forgotten"), forgot++);
  for (const id of o.completeReminders) if (memIds.has(id)) await setMemoryStatus(id, "done");
  const learned: string[] = [];
  for (const p of o.preferences) {
    if (!p.key.trim() || !p.value.trim()) continue;
    await learnPreference(userId, { ...p, source: channel, note: p.note.slice(0, 200) });
    learned.push(`${p.direction} ${p.key}=${p.value}`);
  }
  const moved: string[] = [];
  for (const p of o.priorities) {
    await setPriorityByUser(p.missionId, p.bucket, p.reason || "Moved by you in chat.");
    moved.push(`${ctx.items.find((i) => i.missionId === p.missionId)?.title ?? p.missionId} → ${p.bucket}`);
  }

  const added: string[] = [];
  for (const a of o.addItems) {
    const title = a.title.trim().slice(0, 120);
    if (!title) continue;
    await addWishlistItem(userId, title, a.comment.trim() || null, channel);
    added.push(title);
  }
  // New items get a priority right away so they show up sorted.
  if (added.length) await prioritize(await loadContext(userId));

  const reply = renderTemplate(o.reply, idx);
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel, role: "agent", text: reply, telegramMessageId: null, createdAt: nowIso() });
  return { reply, remembered, forgot, learned, moved, added, fallbackUsed: r.fallbackUsed };
}

/** A wishlist item added by talking to the agent: no product page yet, price unknown. */
export async function addWishlistItem(userId: string, title: string, comment: string | null, channel: "telegram" | "web"): Promise<string> {
  const db = await getDb();
  const now = nowIso();
  const captureId = newId("cap");
  const missionId = newId("mis");
  const url = `lurk://chat/${captureId}`;
  await db.transaction(async (tx) => {
    await tx.insert(schema.captures).values({
      id: captureId, userId, url, canonicalUrl: url, title, brand: null, model: null, gtin: null, imageUrl: null,
      price: null, currency: null, rawComment: comment, details: null, extraction: { source: channel },
      idempotencyKey: `chat_${captureId}`, createdAt: now,
    });
    await tx.insert(schema.missions).values({ id: missionId, userId, captureId, state: "active", researchStatus: "idle", revision: 1, createdAt: now, updatedAt: now });
  });
  return missionId;
}
