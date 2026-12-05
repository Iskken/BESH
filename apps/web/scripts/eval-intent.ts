/**
 * pnpm --filter web eval:intent
 * Runs the six spec comments (§7.4) against the same product and prints the interpretations side by side.
 * Uses the real provider when a key is present; otherwise says so loudly and shows the fake adapter's output.
 */
import "./env";
import { chooseProvider, getLlm } from "../src/server/llm";
import { interpretIntent } from "../src/server/pipeline/intent";
import { DEMO_PRODUCT, SPEC_COMMENTS } from "../src/server/demo";
import { closeDb } from "../src/server/db";

process.env.LURK_QUIET ??= "1";

async function main() {
  const choice = chooseProvider();
  if (choice.provider === "fake") {
    console.log(
      [
        "",
        "=".repeat(78),
        `NO REAL LLM PROVIDER: ${choice.reason}.`,
        "Set LLM_PROVIDER=anthropic|openai and the matching API key in apps/web/.env.local",
        "(or export them) to evaluate the real prompt. Showing the deterministic FAKE adapter below,",
        "which only proves the pipeline shape — it says nothing about prompt quality.",
        "=".repeat(78),
        "",
      ].join("\n"),
    );
  } else {
    const llm = getLlm();
    console.log(`\nEvaluating interpret-intent with ${llm.provider}:${llm.model} (${choice.reason})\n`);
  }

  for (const comment of SPEC_COMMENTS) {
    const { intent, fallbackUsed } = await interpretIntent({ ...DEMO_PRODUCT, rawComment: comment });
    console.log(`"${comment}"`);
    console.log(`  intentType=${intent.intentType}  mode=${intent.mode}  urgency=${intent.urgency}  priceConcern=${intent.priceConcern}${fallbackUsed ? "  [FALLBACK USED]" : ""}`);
    console.log(`  goal: ${intent.goal}`);
    for (const r of intent.requirements) {
      console.log(`  - ${r.key}:${r.value}  ${r.hard ? "HARD" : "soft"}  ${r.source}  conf=${r.confidence}`);
    }
    if (intent.clarifyingQuestion) console.log(`  ? ${intent.clarifyingQuestion}`);
    if (intent.unknowns.length) console.log(`  unknowns: ${intent.unknowns.join("; ")}`);
    console.log("");
  }
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
