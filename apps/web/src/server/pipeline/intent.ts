import { applyIntentRules, fallbackIntent, type Intent } from "@lurk/shared";
import { interpretIntentPrompt, type InterpretIntentInput } from "../llm/prompts/interpret-intent";
import { runPrompt } from "../llm/run";

export interface CaptureLike {
  url: string;
  title: string;
  brand: string | null;
  model: string | null;
  rawComment: string | null;
}

function host(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export function intentInput(capture: CaptureLike): InterpretIntentInput {
  return {
    product: { title: capture.title, brand: capture.brand, model: capture.model, retailerHost: host(capture.url) },
    comment: capture.rawComment?.trim() || null,
  };
}

/** LLM intent → Zod-validated → code rules (§4.3). Falls back to exact-product comparison. */
export async function interpretIntent(capture: CaptureLike): Promise<{ intent: Intent; fallbackUsed: boolean }> {
  const input = intentInput(capture);
  const hasComment = !!input.comment;
  if (!hasComment) {
    // No comment → don't call the model at all; nothing to interpret, no motivation to invent.
    return { intent: applyIntentRules(fallbackIntent(), { hasComment: false }), fallbackUsed: false };
  }
  const r = await runPrompt(interpretIntentPrompt, input, { fallback: fallbackIntent });
  const intent = r.fallbackUsed ? r.output : applyIntentRules(r.output, { hasComment });
  return { intent, fallbackUsed: r.fallbackUsed };
}
