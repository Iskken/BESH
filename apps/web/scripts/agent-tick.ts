// One-off agent run without Telegram polling: sort the wishlist, run proactive checks, print the result.
//   pnpm agent:tick            sort + checks
//   pnpm agent:tick "message"  also send one chat message to the agent and print its reply
import "./env";
import { closeDb, dbLabel } from "../src/server/db";
import { chat } from "../src/server/agent/chat";
import { loadContext } from "../src/server/agent/context";
import { prioritize } from "../src/server/agent/priority";
import { tick } from "../src/server/agent/proactive";
import { learnFromActions } from "../src/server/agent/memory";
import { chooseProvider } from "../src/server/llm";

console.log(`database ${dbLabel()} · AI ${chooseProvider().provider} (${chooseProvider().reason})`);
const msg = process.argv.slice(2).join(" ").trim();
if (msg) {
  const r = await chat(msg, "web");
  console.log(`\nyou:   ${msg}\nagent: ${r.reply}`);
  for (const m of r.remembered) console.log(`  remembered: ${m}`);
  for (const p of r.learned) console.log(`  learned: ${p}`);
  for (const m of r.moved) console.log(`  moved: ${m}`);
  if (r.fallbackUsed) console.log("  (fallback used)");
} else {
  const p = await prioritize(await loadContext());
  console.log(`\nPriorities${p.fallbackUsed ? " (rule fallback)" : ""}:`);
  const ctx = await loadContext();
  for (const i of ctx.items) console.log(`  ${(i.priority?.bucket ?? "-").padEnd(9)} ${i.title}\n            ${i.priority?.reason ?? ""}${i.priority?.deadline ? ` · by ${i.priority.deadline}` : ""}`);
  console.log(`\nLearned from app actions: ${await learnFromActions()}`);
  const t = await tick();
  console.log(`Proactive: price alerts ${t.priceLows}, goal nudges ${t.goalNudges}, reminders ${t.reminders}`);
}
await closeDb();
