// Lurk agent on Telegram: chat with the agent, plus a proactive check every minute
// (price lows, goal nudges, due reminders). Run while demoing:  pnpm agent:bot
//
// Only messages from TELEGRAM_CHAT_ID are answered; anyone else is ignored.
// Uses long polling (getUpdates). If the bot has a webhook set, or another process is
// polling the same bot, Telegram returns 409 and this script says so.
import "./env";
import { dbLabel } from "../src/server/db";
import { chat } from "../src/server/agent/chat";
import { loadContext } from "../src/server/agent/context";
import { prioritize } from "../src/server/agent/priority";
import { tick } from "../src/server/agent/proactive";
import { learnFromActions } from "../src/server/agent/memory";
import { money } from "../src/server/agent/render";
import { chooseProvider } from "../src/server/llm";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim();
const CHAT_ID = process.env.TELEGRAM_CHAT_ID?.trim();
if (!TOKEN || !CHAT_ID) {
  console.error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in apps/web/.env.local.");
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
const send = (text: string) => tg("sendMessage", { chat_id: CHAT_ID, text, disable_web_page_preview: true });

const BUCKET_LABEL = { urgent: "🔴 Urgent", planned: "🟡 Planned", someday: "🟢 Someday", unsorted: "⚪ Unsorted" } as const;

async function listText(): Promise<string> {
  const ctx = await loadContext();
  if (!ctx.items.length) return "Your wishlist is empty.";
  const lines: string[] = [];
  for (const b of ["urgent", "planned", "someday", "unsorted"] as const) {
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

async function memoryText(): Promise<string> {
  const ctx = await loadContext();
  const mem = ctx.memory.map((m) => `• [${m.kind}] ${m.content}${m.remindAt ? ` (remind ${new Date(m.remindAt).toLocaleString("en-GB", { timeZone: "Europe/Budapest" })})` : ""}`);
  const prefs = ctx.preferences.sort((a, b) => b.strength - a.strength).map((p) => `• ${p.direction} ${p.key}: ${p.value} (${Math.round(p.strength * 100)}%)`);
  return [`What I remember:\n${mem.join("\n") || "(nothing yet)"}`, `What I've learned you like:\n${prefs.join("\n") || "(nothing yet)"}`].join("\n\n");
}

const HELP = `I'm Lurk, your shopping agent. Just talk to me, e.g. "I want new winter clothes", "remind me on Friday to check the Kindle", "I never buy refurbished".
/list — your wishlist by priority
/sort — re-sort the wishlist by urgency
/memory — what I remember and have learned about you
/check — run price and reminder checks now`;

async function handle(text: string, messageId: number) {
  const cmd = text.trim().split(/\s+/)[0].toLowerCase().replace(/@.*$/, "");
  if (cmd === "/start" || cmd === "/help") return send(HELP);
  if (cmd === "/list") return send(await listText());
  if (cmd === "/memory") return send(await memoryText());
  if (cmd === "/sort") {
    const r = await prioritize(await loadContext());
    return send(`${r.fallbackUsed ? "Sorted with simple rules (AI unavailable).\n\n" : ""}${await listText()}`);
  }
  if (cmd === "/check") {
    const r = await tick();
    return send(`Checked. Price alerts: ${r.priceLows}, goal nudges: ${r.goalNudges}, reminders: ${r.reminders}.`);
  }
  await tg("sendChatAction", { chat_id: CHAT_ID, action: "typing" }).catch(() => {});
  const r = await chat(text, "telegram", messageId);
  const notes = [
    ...r.remembered.map((m) => `🧠 Remembered: ${m}`),
    ...r.learned.map((p) => `✨ Learned: ${p}`),
    ...r.moved.map((m) => `↕️ Moved: ${m}`),
  ];
  await send([r.reply, notes.join("\n")].filter(Boolean).join("\n\n"));
}

async function runTick() {
  try {
    await learnFromActions();
    const r = await tick();
    if (r.priceLows || r.reminders || r.goalNudges) console.log(`[tick] price alerts ${r.priceLows}, goal nudges ${r.goalNudges}, reminders ${r.reminders}`);
  } catch (e) {
    console.error("[tick] failed:", (e as Error).message);
  }
}

console.log(`Lurk agent bot · database ${dbLabel()} · AI ${chooseProvider().provider} (${chooseProvider().reason}) · checks every ${TICK_MS / 1000}s`);
// Sort anything that has no priority yet, then start.
{
  const ctx = await loadContext();
  if (ctx.items.some((i) => !i.priority)) {
    const r = await prioritize(ctx);
    console.log(`Sorted ${r.output.items.length} items${r.fallbackUsed ? " (rule fallback)" : ""}.`);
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
      if (String(msg.chat.id) !== CHAT_ID) {
        console.warn(`Ignored a message from chat ${msg.chat.id} (not TELEGRAM_CHAT_ID).`);
        continue;
      }
      console.log(`> ${msg.text}`);
      await handle(msg.text, msg.message_id).catch(async (e) => {
        console.error("handle failed:", e);
        await send("Something went wrong on my side. Try again?").catch(() => {});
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
