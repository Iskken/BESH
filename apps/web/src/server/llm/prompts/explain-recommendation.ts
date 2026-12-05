import { z } from "zod";
import type { RecommendationType } from "@lurk/shared";
import { GUARDRAILS, productData, type PromptDef } from "../prompt";

export const ExplainOutput = z.object({
  headline: z.string(),
  explanation: z.string(),
  assumptions: z.array(z.string()),
});
export type ExplainOutput = z.infer<typeof ExplainOutput>;

export interface ExplainOfferRef {
  id: string;
  title: string;
  capabilities: string[];
  fit: string;
  tradeoffs: string[];
}

export interface ExplainInput {
  goal: string;
  intentType: string;
  comment: string | null;
  requirements: { tag: string; hard: boolean; source: string }[];
  decision: { type: RecommendationType; reason: string };
  original: { title: string };
  primary: ExplainOfferRef | null;
  others: ExplainOfferRef[];
  clarifyingQuestion: string | null;
  coolOffDays: number | null;
}

const SYSTEM = `You are Lurk, a personal spending agent. Code has already decided the recommendation type; you only explain it.
Write a short headline (max ~8 words) and a 2–3 sentence explanation in plain, calm English addressed to the user ("you").
Ground it in the user's own reason. Mention trade-offs honestly. Don't pressure them to buy; waiting or not buying is fine.
Refer to offers by their title or ID only from the list given. Don't claim the user can afford anything.
assumptions: short sentences listing what you assumed (they are shown to the user).

${GUARDRAILS}`;

const TEMPLATES: Record<RecommendationType, (i: ExplainInput) => { headline: string; explanation: string }> = {
  clarify: (i) => ({
    headline: "One quick question first",
    explanation: `${i.clarifyingQuestion ?? "We need one detail before comparing offers."} Your answer changes which offers make sense, so we're holding off on a recommendation until then.`,
  }),
  wait: (i) =>
    i.coolOffDays
      ? {
          headline: "Sleep on it",
          explanation: `You didn't mention a specific need, so there's no rush. We'll keep this on your list and check back in ${i.coolOffDays} days; if you still want it then, we'll compare offers.`,
        }
      : {
          headline: "Keep watching for now",
          explanation: "None of the offers we have is clearly better than what you saw. We'll keep this mission open; use Recheck to look again.",
        },
  buy: (i) => ({
    headline: "Consider buying now",
    explanation: `The same product is available${i.primary ? ` (${i.primary.title})` : ""} at or below the price you saw, and it fits what you said you need.`,
  }),
  substitute: (i) => ({
    headline: "A cheaper option does the job",
    explanation: `${i.primary ? `${i.primary.title} ` : "An alternative "}meets everything you said you need${i.primary?.tradeoffs.length ? `, with trade-offs: ${i.primary.tradeoffs.join(", ")}` : ""}. It's meaningfully cheaper than the product you saved.`,
  }),
  consolidate: () => ({
    headline: "Covered by a combined purchase",
    explanation: "You accepted a plan where one product covers this need together with another item on your list.",
  }),
  skip: () => ({
    headline: "Skip this one",
    explanation: "You said you're no longer interested, so we've stopped looking for offers.",
  }),
};

/** Template explanation: the fallback (architecture §7.3) and the fake adapter's output. */
export function templateExplanation(input: ExplainInput): ExplainOutput {
  const t = TEMPLATES[input.decision.type](input);
  const assumptions = input.requirements
    .filter((r) => r.source === "inferred")
    .map((r) => `Assumed ${r.tag.replace(":", ": ").replace(/_/g, " ")} matters (${r.hard ? "required" : "nice to have"}).`);
  return { ...t, assumptions };
}

export const explainRecommendationPrompt: PromptDef<ExplainInput, ExplainOutput> = {
  name: "explain-recommendation",
  version: "1",
  schemaName: "explain_recommendation",
  schema: ExplainOutput,
  system: SYSTEM,
  maxTokens: 800,
  buildUser: (input) =>
    [
      `User's goal: ${input.goal} (intent: ${input.intentType})`,
      `User's own words: ${input.comment ? JSON.stringify(input.comment) : "(no comment)"}`,
      `Requirements:\n${input.requirements.map((r) => `- ${r.tag} (${r.hard ? "hard" : "soft"}, ${r.source})`).join("\n") || "- none"}`,
      `Decision (made by code): ${input.decision.type} — ${input.decision.reason}`,
      input.coolOffDays ? `Cool-off period: ${input.coolOffDays} days.` : "",
      input.clarifyingQuestion ? `Open question for the user: ${input.clarifyingQuestion}` : "",
      "Product they saved:",
      productData(input.original),
      "Recommended offer (may be none):",
      productData(input.primary),
      "Other offers considered:",
      productData(input.others),
    ]
      .filter(Boolean)
      .join("\n\n"),
  fake: templateExplanation,
};

const PRICE_PATTERN = /\d[\d\s.,]*\s?(ft|huf|forint|€|eur|\$|usd)\b|€\s?\d|\$\s?\d/i;
const URL_PATTERN = /https?:\/\/|www\./i;
const SAVING_PATTERN = /\bsav(e|es|ing|ings)\s+(of\s+)?\d|\d+\s?%/i;

/**
 * Code post-check: the explanation may not contain prices, savings figures or URLs,
 * nor mention catalog offer IDs that weren't passed in.
 */
export function checkExplanation(out: ExplainOutput, allowedIds: Set<string>, allCatalogIds: string[]): string | null {
  const text = [out.headline, out.explanation, ...out.assumptions].join("\n");
  if (PRICE_PATTERN.test(text)) return "mentions a price";
  if (SAVING_PATTERN.test(text)) return "mentions a savings figure";
  if (URL_PATTERN.test(text)) return "mentions a URL";
  const foreign = allCatalogIds.find((id) => !allowedIds.has(id) && new RegExp(`\\b${id}\\b`).test(text));
  if (foreign) return `references offer ${foreign} that wasn't provided`;
  return null;
}
