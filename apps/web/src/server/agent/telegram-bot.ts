import { onItemSaved } from "./instant";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";
import { logEvent } from "../log";
import { DEFAULT_USER_ID, listUsers, userByTelegramChat } from "../user";
import { chat } from "./chat";
import { loadContext } from "./context";
import { prioritize } from "./priority";
import { checkIn, DEMO_LABEL, demoNudge, tick, tickAll } from "./proactive";
import { NUDGE_KINDS, type NudgeKind } from "./nudges";
import { clearConversation } from "./clear";
import { logTelegramMessage } from "./telegram-log";
import { findLink, readSharedLink, saveSharedProduct, textBesidesLink, type SharedProduct } from "./share";
import { learnFromActions } from "./memory";
import { money } from "./render";
import { linkTelegramChat, takeTelegramLink } from "../accounts";

/**
 * The Lurk agent on Telegram. One handler for both ways of receiving messages: the webhook on Vercel
 * (/api/telegram/webhook) and long polling locally (scripts/agent-bot.ts). The proactive checks run from
 * /api/cron/agent (scheduled by GitHub Actions) or the local script's timer.
 *
 * Many users: each Telegram chat is linked to one Lurk user (users.telegram_chat_id). A Telegram chat we
 * have not seen gets its own new account automatically. TELEGRAM_CHAT_ID (optional) is the default user's chat.
 */

const token = () => {
  const t = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!t) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  return t;
};
const DEFAULT_CHAT = () => process.env.TELEGRAM_CHAT_ID?.trim() || null;

export async function tg(method: string, body: object): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${token()}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`${method} ${res.status}: ${json.description ?? ""}`), { status: res.status });
  return json.result;
}

const send = async (chatId: string, text: string) => {
  const r = await tg("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
  await logTelegramMessage(chatId, r?.message_id);
  return r;
};

const BUCKET_LABEL = { priority: "⭐ Priority", upcoming: "📅 Upcoming", deals: "🏷️ Good deals", later: "🕒 For later", unsorted: "⚪ Unsorted" } as const;

export async function listText(userId: string): Promise<string> {
  const ctx = await loadContext(userId);
  if (!ctx.items.length) return "Your wishlist is empty.";
  const lines: string[] = [];
  for (const b of ["priority", "upcoming", "deals", "later", "unsorted"] as const) {
    const items = ctx.items.filter((i) => (i.priority?.bucket ?? "unsorted") === b);
    if (!items.length) continue;
    lines.push(BUCKET_LABEL[b]);
    for (const i of items) {
      const saved = i.offers.find((o) => o.kind === "saved");
      const price = saved?.price != null ? ` · ${money(saved.price)}` : "";
      const low = i.offers.some((o) => o.kind !== "substitute" && o.stats?.isNew60Low) ? " · 📉 60-day low" : "";
      lines.push(`• ${i.title}${price}${low}\n   ${i.priority?.reason ?? "Not sorted yet."}${i.priority?.deadline ? ` (by ${i.priority.deadline})` : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

export async function memoryText(userId: string): Promise<string> {
  const ctx = await loadContext(userId);
  const mem = ctx.memory.map((m) => `• [${m.kind}] ${m.content}${m.remindAt ? ` (remind ${new Date(m.remindAt).toLocaleString("en-GB", { timeZone: "Europe/Budapest" })})` : ""}`);
  const prefs = ctx.preferences.sort((a, b) => b.strength - a.strength).map((p) => `• ${p.direction} ${p.key}: ${p.value} (${Math.round(p.strength * 100)}%)`);
  return [`What I remember:\n${mem.join("\n") || "(nothing yet)"}`, `What I've learned you like:\n${prefs.join("\n") || "(nothing yet)"}`].join("\n\n");
}

export const HELP = `I'm Lurk, your shopping agent. I watch your wishlist, sort it by urgency, learn what you like and ping you when something's worth acting on. To save a product, send me its link (or share it to me from any shopping app). You can also ask me to remove, rename or change items.
Talk to me, e.g. "remind me on Friday evening to check the Kindle", "I never buy refurbished", "move the lamp to for later".
/list — your wishlist by priority
/sort — re-sort the wishlist by urgency
/memory — what I remember and have learned about you
/check — run price and reminder checks now
/checkin — let the agent look over your list and decide whether to tell you something
/whoami — which Lurk account this is and how to sign in on the website
/clear — clear this chat here and on the website`;

/**
 * Each Telegram account is its own Lurk account: a chat we haven't seen gets a new account automatically.
 * We keep the account's Telegram @username up to date, because that's what people type to sign in on the
 * website and in the extension (the sign-in code is then sent to this chat).
 */
async function resolveUser(chatId: string, username: string, firstName: string) {
  const db = await getDb();
  let u: Awaited<ReturnType<typeof listUsers>>[number] | null = await userByTelegramChat(chatId);
  if (!u && chatId === DEFAULT_CHAT()) u = (await listUsers()).find((x) => x.id === DEFAULT_USER_ID) ?? null;
  const handle = username.trim().replace(/^@+/, "").toLowerCase() || null;
  if (!u) {
    const id = newId("usr");
    await db.insert(schema.users).values({ id, name: firstName || (handle ? `@${handle}` : "New user"), persona: null, about: null, telegramChatId: chatId, createdAt: nowIso() });
    u = (await userByTelegramChat(chatId))!;
    await send(chatId, `Welcome${firstName ? `, ${firstName}` : ""}! This Telegram account now has its own Lurk wishlist.\n\n${HELP}${handle ? "" : "\n\nTip: set a username in Telegram (Settings → Username) so you can sign in on the website and in the extension."}`);
  }
  if (handle && u.telegramUsername !== handle) {
    // A username moves with the Telegram account: free it from any other account first.
    await db.update(schema.users).set({ telegramUsername: null }).where(eq(schema.users.telegramUsername, handle));
    await db.update(schema.users).set({ telegramUsername: handle }).where(eq(schema.users.id, u.id));
  }
  return u;
}

async function logChat(userId: string, role: "user" | "agent", text: string, telegramMessageId?: number) {
  const db = await getDb();
  await db.insert(schema.chatMessages).values({ id: newId("chat"), userId, channel: "telegram", role, text, telegramMessageId: telegramMessageId ?? null, createdAt: nowIso() });
}

/** Save a shared product, let the agent sort it, and confirm with its section. */
async function saveShare(userId: string, product: SharedProduct, reason: string | null, reply: (t: string) => Promise<unknown>) {
  const missionId = await saveSharedProduct(userId, product, reason);
  await prioritize(await loadContext(userId));
  const ctx = await loadContext(userId);
  const p = ctx.items.find((i) => i.missionId === missionId)?.priority;
  const label = p ? BUCKET_LABEL[p.bucket] : "⚪ Unsorted";
  const text = `🛒 Saved to your wishlist: ${product.title}\n${product.price != null ? money(product.price) : "Price not found on the page"} · ${label}${p?.reason ? `\n${p.reason}` : ""}`;
  await reply(text);
  await logChat(userId, "agent", text);
  await onItemSaved(userId, missionId);
}

async function handle(chatId: string, text: string, messageId: number, firstName: string, username = "") {
  // "Connect Telegram" from the website's profile page arrives as /start <one-time code>: link this chat to that
  // account (before an unknown chat would get an account of its own).
  const connectCode = text.trim().match(/^\/start\s+([A-Za-z0-9_-]{16,64})$/)?.[1];
  if (connectCode) {
    const userId = await takeTelegramLink(connectCode);
    if (!userId) return send(chatId, "This connect link has expired. Open your Lurk profile and press “Connect Telegram” again.");
    const r = await linkTelegramChat(userId, chatId, username || null, firstName || null);
    return send(
      chatId,
      `Connected ✅ This chat is now linked to your Lurk wishlist${r.merged ? ", and I moved the wishlist you had here into it" : ""}. I'll send price alerts and reminders here, and you can sign in on any device with ${username ? `@${username}` : "your Telegram @username"}.\n\n${HELP}`,
    );
  }
  const user = await resolveUser(chatId, username, firstName);
  const cmd = text.trim().split(/\s+/)[0].toLowerCase().replace(/@.*$/, "");
  // Commands (/list, /memory, …) are answered here without the agent; log them too, so the website's
  // Assistant page shows the same conversation as Telegram.
  // Demo triggers for the presenter: not logged as chat, and the command itself is deleted from Telegram,
  // so the audience only sees the agent's message arrive (in Telegram and on the website).
  if (cmd === "/demo" || cmd.startsWith("/demo_")) {
    await tg("deleteMessage", { chat_id: chatId, message_id: messageId }).catch(() => {});
    const kind = cmd.slice("/demo_".length);
    if (cmd === "/demo" || !(kind === "auto" || (NUDGE_KINDS as string[]).includes(kind))) {
      const menu = [...NUDGE_KINDS.map((k) => `/demo_${k} — ${DEMO_LABEL[k]}`), "/demo_auto — what the agent would send right now on its own"].join("\n");
      const m = await tg("sendMessage", { chat_id: chatId, text: `Demo triggers (tap one; this menu and your tap are not saved in the chat):\n${menu}` });
      if (m?.message_id) setTimeout(() => void tg("deleteMessage", { chat_id: chatId, message_id: m.message_id }).catch(() => {}), 60_000);
      return;
    }
    const r = await demoNudge(user.id, kind as NudgeKind | "auto");
    // On success the agent's message is the only thing that appears; otherwise tell the presenter (and clean up).
    if (!r.sent) {
      const m = await tg("sendMessage", { chat_id: chatId, text: `Demo: ${r.message}` });
      if (m?.message_id) setTimeout(() => void tg("deleteMessage", { chat_id: chatId, message_id: m.message_id }).catch(() => {}), 20_000);
    }
    return;
  }
  const isCommand = cmd.startsWith("/");
  if (isCommand) await logChat(user.id, "user", text, messageId);
  const send1 = async (t: string) => {
    await send(chatId, t);
    if (isCommand) await logChat(user.id, "agent", t);
  };
  if (cmd === "/start" || cmd === "/help") return send1(`Hi ${user.name}!\n\n${HELP}`);
  if (cmd === "/whoami") return send1(`This chat is the Lurk account "${user.name}"${username ? ` (@${username})` : ""}. Sign in on the website or in the extension with ${username ? `@${username}` : "your Telegram @username"}.`);
  if (cmd === "/clear") {
    const r = await clearConversation(user.id);
    const note = r.telegramTooOld ? ` ${r.telegramTooOld} message${r.telegramTooOld === 1 ? " was" : "s were"} older than 48 hours, and Telegram doesn't let bots delete those.` : "";
    // Sent after the wipe and not logged as chat, so the website shows an empty conversation.
    await tg("sendMessage", { chat_id: chatId, text: `🧹 Chat cleared here and on the website.${note}` }).then((m) => logTelegramMessage(chatId, m?.message_id));
    return;
  }
  if (cmd === "/list") return send1(await listText(user.id));
  if (cmd === "/memory") return send1(await memoryText(user.id));
  if (cmd === "/sort") {
    const r = await prioritize(await loadContext(user.id), "all");
    return send1(`${r.fallbackUsed ? "Sorted with simple rules (AI unavailable).\n\n" : ""}${await listText(user.id)}`);
  }
  if (cmd === "/checkin") {
    await tg("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
    const r = await checkIn(user.id, { force: true });
    // When it sends, the message itself arrives via Telegram; otherwise say why it stayed quiet.
    if (!r.sent) return send1(`Nothing worth bothering you about right now. (${r.why})`);
    return;
  }
  if (cmd === "/check") {
    const r = await tick(user.id);
    return send1(`Checked. Price alerts: ${r.priceLows}, goal nudges: ${r.goalNudges}, reminders: ${r.reminders}.`);
  }
  // Share to Lurk: a product link (sent or shared from any app) is saved like the extension does.
  const link = findLink(text);
  const pendingKey = `share_pending:${user.id}`;
  const db = await getDb();
  if (link) {
    await tg("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
    await logChat(user.id, "user", text, messageId);
    const product = await readSharedLink(link);
    const reason = textBesidesLink(text);
    const priceText = !product.readOk ? "the shop didn't let me read the page, so I'll save the link as is" : product.price != null ? money(product.price) : "price not found on the page";
    if (reason) return saveShare(user.id, product, reason, send1);
    await db.insert(schema.settings).values({ key: pendingKey, value: JSON.stringify({ product, at: nowIso() }) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify({ product, at: nowIso() }) } });
    const ask = `Got it: ${product.title} (${priceText}).\nWhy do you want it? A few words help me prioritise. (Or send "skip".)`;
    await send(chatId, ask);
    await logChat(user.id, "agent", ask);
    return;
  }
  const [pending] = await db.select().from(schema.settings).where(eq(schema.settings.key, pendingKey)).limit(1);
  if (pending) {
    await db.delete(schema.settings).where(eq(schema.settings.key, pendingKey));
    const p = JSON.parse(pending.value) as { product: SharedProduct; at: string };
    if (Date.now() - Date.parse(p.at) < 30 * 60_000) {
      await logChat(user.id, "user", text, messageId);
      return saveShare(user.id, p.product, /^skip$/i.test(text.trim()) ? null : text, send1);
    }
  }

  await tg("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
  const r = await chat(user.id, text, "telegram", messageId);
  const notes = [
    ...r.removed.map((t) => `🗑 Removed: ${t}`),
    ...r.edited.map((t) => `✏️ Updated: ${t}`),
    ...r.remembered.map((m) => `🧠 Remembered: ${m}`),
    ...r.learned.map((p) => `✨ Learned: ${p}`),
    ...r.moved.map((m) => `↕️ Moved: ${m}`),
  ];
  await send1([r.reply, notes.join("\n")].filter(Boolean).join("\n\n"));
}

/** One Telegram update (a private text message): answered by the agent. Errors are reported to the chat. */
export async function handleUpdate(update: any): Promise<void> {
  const msg = update?.message;
  if (!msg?.text || msg.chat?.type !== "private") return;
  const chatId = String(msg.chat.id);
  await logTelegramMessage(chatId, msg.message_id);
  await handle(chatId, msg.text, msg.message_id, msg.from?.first_name ?? "", msg.from?.username ?? "").catch(async (e) => {
    logEvent("telegram.handle_failed", { chatId, error: (e as Error).message.slice(0, 200) });
    await send(chatId, "Something went wrong on my side. Try again?").catch(() => {});
  });
}

/** The proactive checks for every user: learn from actions, sort new items, price lows, reminders, check-ins. */
export async function runTick(): Promise<Record<string, unknown>> {
  for (const u of await listUsers()) await learnFromActions(u.id);
  const all = await tickAll();
  for (const [id, r] of Object.entries(all))
    if (r.priceLows || r.reminders || r.goalNudges || r.sorted || r.checkin) logEvent("agent.tick", { userId: id, sorted: r.sorted, priceLows: r.priceLows, goalNudges: r.goalNudges, reminders: r.reminders, nudge: r.nudge });
  return all;
}

/** Record the @username of linked accounts that have none yet (it's what people type to sign in). */
export async function backfillUsernames(): Promise<void> {
  for (const u of await listUsers()) {
    if (!u.telegramChatId || u.telegramUsername) continue;
    try {
      const c = await tg("getChat", { chat_id: u.telegramChatId });
      const handle = typeof c?.username === "string" ? c.username.toLowerCase() : null;
      if (handle) {
        const db = await getDb();
        await db.update(schema.users).set({ telegramUsername: null }).where(eq(schema.users.telegramUsername, handle));
        await db.update(schema.users).set({ telegramUsername: handle }).where(eq(schema.users.id, u.id));
      }
    } catch {
      // chat unreachable: they'll get their username recorded the next time they write
    }
  }
}

/** Sort anything that has no priority yet. */
export async function sortUnsorted(): Promise<void> {
  for (const u of await listUsers()) {
    const ctx = await loadContext(u.id);
    if (ctx.items.some((i) => !i.priority)) await prioritize(ctx);
  }
}
