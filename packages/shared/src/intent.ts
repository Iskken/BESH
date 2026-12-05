import { z } from "zod";
import { isCapabilityNamespace, toCapability } from "./capabilities";

/** Intent schema (architecture §4.3). Also the LLM output schema. */
export const IntentRequirement = z.object({
  key: z.string(), // e.g. "power", "use", "bits"
  value: z.string(), // e.g. "electric", "furniture_assembly"
  hard: z.boolean(),
  source: z.enum(["stated", "inferred"]),
  confidence: z.number().min(0).max(1),
});
export type IntentRequirement = z.infer<typeof IntentRequirement>;

export const INTENT_TYPES = [
  "practical_need",
  "feature_interest",
  "exploratory",
  "gift",
  "urgent_task",
  "flexible_need",
  "unknown",
] as const;

export const Intent = z.object({
  goal: z.string(),
  intentType: z.enum(INTENT_TYPES),
  mode: z.enum(["exact", "flexible", "unclear"]),
  requirements: z.array(IntentRequirement),
  urgency: z.enum(["none", "soon", "urgent", "unknown"]),
  deadline: z.string().nullable(),
  priceConcern: z.enum(["none", "some", "strong", "unknown"]),
  unknowns: z.array(z.string()),
  clarifyingQuestion: z.string().nullable(),
  assumptions: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

export const INFERRED_HARD_MIN_CONFIDENCE = 0.8;

/** Intent fallback (architecture §7.3). */
export function fallbackIntent(): Intent {
  return {
    goal: "Get this product at a good total price.",
    intentType: "unknown",
    mode: "exact",
    requirements: [],
    urgency: "unknown",
    deadline: null,
    priceConcern: "unknown",
    unknowns: [],
    clarifyingQuestion: null,
    assumptions: ["Couldn't interpret the comment; comparing the exact product."],
  };
}

/** No comment → exact-product comparison, no invented motivation (spec §7.1). */
export function noCommentIntent(): Intent {
  return {
    goal: "Compare this exact product across retailers.",
    intentType: "unknown",
    mode: "exact",
    requirements: [],
    urgency: "unknown",
    deadline: null,
    priceConcern: "unknown",
    unknowns: ["No reason was given, so no motivation is assumed."],
    clarifyingQuestion: null,
    assumptions: ["No comment given; comparing the exact product only."],
  };
}

/**
 * Rules enforced in code after parsing (architecture §4.3):
 * - capability-type requirement values must be in the controlled vocabulary,
 *   otherwise they move to `unknowns`;
 * - an inferred requirement can only be hard with confidence ≥ 0.8
 *   (such requirements are flagged for confirmation in the UI, see `needsConfirmation`);
 * - no comment → the neutral no-comment intent.
 */
export function applyIntentRules(raw: Intent, opts: { hasComment: boolean }): Intent {
  if (!opts.hasComment) return noCommentIntent();
  const unknowns = [...raw.unknowns];
  const requirements: IntentRequirement[] = [];
  const seen = new Set<string>();
  for (const r of raw.requirements) {
    const key = r.key.trim().toLowerCase();
    let value = r.value.trim();
    if (isCapabilityNamespace(key)) {
      const cap = toCapability(key, value);
      if (!cap) {
        unknowns.push(`${key}: ${value} (not in capability vocabulary)`);
        continue;
      }
      value = cap.slice(key.length + 1);
    }
    const dedupe = `${key}:${value.toLowerCase()}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const confidence = Math.min(1, Math.max(0, r.confidence));
    const hard =
      r.source === "stated" ? r.hard : r.hard && confidence >= INFERRED_HARD_MIN_CONFIDENCE;
    requirements.push({ key, value, hard, source: r.source, confidence });
  }
  return { ...raw, requirements, unknowns };
}

/** An inferred hard requirement must be confirmed by the user in the UI. */
export function needsConfirmation(r: { hard: boolean; source: string }): boolean {
  return r.hard && r.source === "inferred";
}
