import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { runPrompt } from "../llm/run";
import { chatPrompt, type ChatInput } from "../llm/prompts/agent-chat";
import { loadContext, cheapestSame, savedOffer, type AgentContext } from "./context";
import { learnPreference, remember, setMemoryStatus } from "./memory";
import { prioritize, setPriorityByUser } from "./priority";
import { checkTemplate, offerIndex, renderTemplate } from "./render";
import { gateWrites, type Rejection } from "./gate";
import { logEvent } from "../log";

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
  rejected: Rejection[];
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
    postCheck: (o) => checkTemplate(o.reply, offerIds),
  });

  // Allow-list gate: only writes that quote the user and meet the rules are saved.
  const recentUser = ctx.history.filter((h) => h.role === "user").slice(-3).map((h) => h.text);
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

  const added: string[] = [];
  for (const a of o.addItems) {
    const title = a.title.trim().slice(0, 120);
    await addWishlistItem(userId, title, a.comment.trim() || null, channel);
    added.push(title);
  }
  // New items get a priority right away so they show up sorted.
  if (added.length) await prioritize(await loadContext(userId));

  let reply = renderTemplate(o.reply, idx);
  // The model may have said it saved something the gate blocked: say so plainly.
  if (gate.rejected.length) reply += `\n\n(Not saved: ${gate.rejected.map((x) => `${x.what.replace(/^\w+: /, "")} — ${friendly(x.why)}`).join("; ")}.)`;
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel, role: "agent", text: reply, telegramMessageId: null, createdAt: nowIso() });
  return { reply, remembered, forgot, learned, moved, added, rejected: gate.rejected, fallbackUsed: r.fallbackUsed };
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

function friendly(why: string): string {
  if (why.includes("concrete detail")) return "tell me what kind, plus a size, use, budget or deadline";
  if (why.includes("without a time")) return "tell me when to remind you";
  if (why.includes("past or over")) return "that time doesn't work";
  if (why.includes("already on")) return "it's already on your list";
  return "I couldn't tie it to what you wrote";
}
