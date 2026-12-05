// Lurk agent on Telegram: chat with the agent, plus a proactive check every minute
// (price lows, goal nudges, due reminders) for every user. Run while demoing:  pnpm agent:bot
//
// Many users: each Telegram chat is linked to one Lurk user (users.telegram_chat_id).
// An unlinked chat can pick a user with /iam <name> or start fresh with /new.
// TELEGRAM_CHAT_ID (optional) is treated as the default user's chat.
// Uses long polling (getUpdates). If the bot has a webhook set, or another process is
// polling the same bot, Telegram returns 409 and this script says so.
import "./env";
import { dbLabel } from "../src/server/db";
import { chat } from "../src/server/agent/chat";
import { loadContext } from "../src/server/agent/context";
import { prioritize } from "../src/server/agent/priority";
import { checkIn, tick, tickAll } from "../src/server/agent/proactive";
import { clearConversation } from "../src/server/agent/clear";
import { logTelegramMessage } from "../src/server/agent/telegram-log";
import { findLink, readSharedLink, saveSharedProduct, textBesidesLink, type SharedProduct } from "../src/server/agent/share";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../src/server/db";
import { newId, nowIso } from "../src/server/ids";
import { DEFAULT_USER_ID, listUsers, userByTelegramChat } from "../src/server/user";
import { learnFromActions } from "../src/server/agent/memory";
import { money } from "../src/server/agent/render";
import { chooseProvider } from "../src/server/llm";
import { TG_USERNAME_MAP_KEY } from "../src/server/ui/feed";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim();
const DEFAULT_CHAT = process.env.TELEGRAM_CHAT_ID?.trim() || null;
if (!TOKEN) {
  console.error("Set TELEGRAM_BOT_TOKEN in apps/web/.env.local (the whole string, digits:letters).");
  process.exit(1);
}
const API = `https://api.telegram.org/bot${TOKEN}`;
const TICK_MS = Number(process.env.AGENT_TICK_SECONDS ?? 60) * 1000;

async function tg(method: string, body: object): Promise<any> {
  const res = await fetch(`${API}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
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

async function listText(userId: string): Promise<string> {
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

async function memoryText(userId: string): Promise<string> {
  const ctx = await loadContext(userId);
  const mem = ctx.memory.map((m) => `• [${m.kind}] ${m.content}${m.remindAt ? ` (remind ${new Date(m.remindAt).toLocaleString("en-GB", { timeZone: "Europe/Budapest" })})` : ""}`);
  const prefs = ctx.preferences.sort((a, b) => b.strength - a.strength).map((p) => `• ${p.direction} ${p.key}: ${p.value} (${Math.round(p.strength * 100)}%)`);
  return [`What I remember:\n${mem.join("\n") || "(nothing yet)"}`, `What I've learned you like:\n${prefs.join("\n") || "(nothing yet)"}`].join("\n\n");
}

const HELP = `I'm Lurk, your shopping agent. I watch your wishlist, sort it by urgency, learn what you like and ping you when something's worth acting on. To save a product, send me its link (or share it to me from any shopping app). You can also ask me to remove, rename or change items.
Talk to me, e.g. "remind me on Friday evening to check the Kindle", "I never buy refurbished", "move the lamp to for later".
/list — your wishlist by priority
/sort — re-sort the wishlist by urgency
/memory — what I remember and have learned about you
/check — run price and reminder checks now
/checkin — let the agent look over your list and decide whether to tell you something
/whoami — which Lurk user this chat is linked to
/clear — clear this chat here and on the website`;

async function resolveUser(chatId: string, username?: string) {
  const u = await userByTelegramChat(chatId);
  if (u) return u;
  const handle = username?.trim().replace(/^@+/, "").toLowerCase();
  if (handle) {
    const db = await getDb();
    const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, TG_USERNAME_MAP_KEY)).limit(1);
    if (row) {
      try {
        const map = JSON.parse(row.value) as Record<string, string>;
        const targetId = map[handle];
        const matched = targetId ? (await listUsers()).find((x) => x.id === targetId) : undefined;
        if (matched) {
          await linkChat(chatId, matched.id);
          return matched;
        }
      } catch {
        // ignore malformed map
      }
    }
  }
  if (chatId === DEFAULT_CHAT) return (await listUsers()).find((x) => x.id === DEFAULT_USER_ID) ?? null;
  return null;
}

async function linkChat(chatId: string, userId: string) {
  const db = await getDb();
  await db.update(schema.users).set({ telegramChatId: null }).where(eq(schema.users.telegramChatId, chatId));
  await db.update(schema.users).set({ telegramChatId: chatId }).where(eq(schema.users.id, userId));
}

/** Unlinked chat: choose an existing (unlinked) user, or create a new one. */
async function onboard(chatId: string, text: string, firstName: string) {
  const [cmd, ...rest] = text.trim().split(/\s+/);
  const users = await listUsers();
  const free = users.filter((u) => !u.telegramChatId);
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (cmd.toLowerCase() === "/iam" && rest.length) {
    const want = norm(rest.join(" "));
    const u = users.find((x) => norm(x.name) === want || x.id === `usr_${want}`);
    if (!u) return send(chatId, `No user called "${rest.join(" ")}". Free users: ${free.map((x) => x.name).join(", ") || "none"}.`);
    if (u.telegramChatId && u.telegramChatId !== chatId) return send(chatId, `${u.name} is already linked to another Telegram chat.`);
    await linkChat(chatId, u.id);
    return send(chatId, `Linked. You're ${u.name}${u.persona ? ` (${u.persona})` : ""}.\n\n${HELP}`);
  }
  if (cmd.toLowerCase() === "/new") {
    const db = await getDb();
    const id = newId("usr");
    await db.insert(schema.users).values({ id, name: firstName || "New user", persona: null, about: null, telegramChatId: chatId, createdAt: nowIso() });
    return send(chatId, `Welcome, ${firstName || "there"}! Your wishlist is empty for now.\n\n${HELP}`);
  }
  return send(chatId, `Hi! This chat isn't linked to a Lurk user yet.\nPick one: ${free.map((u) => `/iam ${u.name}`).join("  ") || "(none free)"}\nOr start fresh: /new`);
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
}

async function handle(chatId: string, text: string, messageId: number, firstName: string, username = "") {
  const user = await resolveUser(chatId, username);
  if (!user) return onboard(chatId, text, firstName);
  const cmd = text.trim().split(/\s+/)[0].toLowerCase().replace(/@.*$/, "");
  // Commands (/list, /memory, …) are answered here without the agent; log them too, so the website's
  // Assistant page shows the same conversation as Telegram.
  const isCommand = cmd.startsWith("/");
  if (isCommand) await logChat(user.id, "user", text, messageId);
  const send1 = async (t: string) => {
    await send(chatId, t);
    if (isCommand) await logChat(user.id, "agent", t);
  };
  if (cmd === "/start" || cmd === "/help") return send1(`Hi ${user.name}!\n\n${HELP}`);
  if (cmd === "/whoami") return send1(`This chat is ${user.name}${user.persona ? ` (${user.persona})` : ""}. Switch with /iam <name>.`);
  if (cmd === "/iam") return onboard(chatId, text, firstName);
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

async function runTick() {
  try {
    for (const u of await listUsers()) await learnFromActions(u.id);
    const all = await tickAll();
    for (const [id, r] of Object.entries(all))
      if (r.priceLows || r.reminders || r.goalNudges || r.sorted || r.checkin) console.log(`[tick] ${id}: sorted ${r.sorted} new, price alerts ${r.priceLows}, goal nudges ${r.goalNudges}, reminders ${r.reminders}, check-in ${r.checkin ? "sent" : "quiet"}`);
  } catch (e) {
    console.error("[tick] failed:", (e as Error).message);
  }
}

console.log(`Lurk agent bot · database ${dbLabel()} · AI ${chooseProvider().provider} (${chooseProvider().reason}) · checks every ${TICK_MS / 1000}s`);
// Sort anything that has no priority yet, then start.
for (const u of await listUsers()) {
  const ctx = await loadContext(u.id);
  if (ctx.items.some((i) => !i.priority)) {
    const r = await prioritize(ctx);
    console.log(`Sorted ${r.output.items.length} items for ${u.name}${r.fallbackUsed ? " (rule fallback)" : ""}.`);
  }
}
await runTick();
setInterval(runTick, TICK_MS);

let offset = 0;
for (;;) {
  try {
    const updates: any[] = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
    for (const u of updates) {
      offset = u.update_id + 1;
      const msg = u.message;
      if (!msg?.text) continue;
      if (msg.chat.type !== "private") continue;
      const chatId = String(msg.chat.id);
      console.log(`> [${chatId}] ${msg.text}`);
      await logTelegramMessage(chatId, msg.message_id);
      await handle(chatId, msg.text, msg.message_id, msg.from?.first_name ?? "", msg.from?.username ?? "").catch(async (e) => {
        console.error("handle failed:", e);
        await send(chatId, "Something went wrong on my side. Try again?").catch(() => {});
      });
    }
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 409) {
      console.error("Telegram says another process is reading this bot (a webhook or another poller). Stop it, then restart. Retrying in 10s.");
      await new Promise((r) => setTimeout(r, 10_000));
    } else {
      console.error("getUpdates failed:", (e as Error).message);
      await new Promise((r) => setTimeout(r, 3_000));
    }
  }
}
