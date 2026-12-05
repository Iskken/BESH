// One-off agent run without Telegram polling, for one user (LURK_USER, default usr_anna).
//   pnpm agent:tick                       sort + proactive checks
//   pnpm agent:tick "message"             send one chat message and print the reply
//   LURK_USER=usr_gergo pnpm agent:tick   pick the user
import "./env";
import { closeDb, dbLabel } from "../src/server/db";
import { chat } from "../src/server/agent/chat";
import { loadContext } from "../src/server/agent/context";
import { prioritize } from "../src/server/agent/priority";
import { tick } from "../src/server/agent/proactive";
import { learnFromActions } from "../src/server/agent/memory";
import { chooseProvider } from "../src/server/llm";

const userId = process.env.LURK_USER?.trim() || "usr_anna";
console.log(`user ${userId} · database ${dbLabel()} · AI ${chooseProvider().provider} (${chooseProvider().reason})`);
const msg = process.argv.slice(2).join(" ").trim();
if (msg) {
  const r = await chat(userId, msg, "web");
  console.log(`\nyou:   ${msg}\nagent: ${r.reply}`);
  for (const t of r.added) console.log(`  added: ${t}`);
  for (const t of r.removed) console.log(`  removed: ${t}`);
  for (const t of r.edited) console.log(`  edited: ${t}`);
  for (const m of r.remembered) console.log(`  remembered: ${m}`);
  for (const p of r.learned) console.log(`  learned: ${p}`);
  for (const m of r.moved) console.log(`  moved: ${m}`);
  if (r.fallbackUsed) console.log("  (fallback used)");
} else {
  const p = await prioritize(await loadContext(userId), "all");
  console.log(`\nPriorities${p.fallbackUsed ? " (rule fallback)" : ""}:`);
  const ctx = await loadContext(userId);
  for (const i of ctx.items) console.log(`  ${(i.priority?.bucket ?? "-").padEnd(9)} ${i.title}\n            ${i.priority?.reason ?? ""}${i.priority?.deadline ? ` · by ${i.priority.deadline}` : ""}`);
  console.log(`\nLearned from app actions: ${await learnFromActions(userId)}`);
  const t = await tick(userId);
  console.log(`Proactive: price alerts ${t.priceLows}, goal nudges ${t.goalNudges}, reminders ${t.reminders}`);
}
await closeDb();
