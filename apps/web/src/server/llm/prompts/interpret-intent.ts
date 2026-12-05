import { CAPABILITIES, Intent, type IntentRequirement } from "@lurk/shared";
import { GUARDRAILS, productData, userComment, type PromptDef } from "../prompt";

export interface InterpretIntentInput {
  product: {
    title: string;
    brand: string | null;
    model: string | null;
    retailerHost: string | null;
  };
  comment: string | null;
}

const SYSTEM = `You are Lurk's intent interpreter. A user saved a product to their wishlist and optionally wrote one sentence about why.
Turn that into a structured purchasing intent. Your job is to understand the NEED, not to judge the product.

Rules:
- goal: one sentence describing the user's desired outcome, in plain English.
- intentType:
  practical_need = they need the kind of tool for something; feature_interest = excited about this product/feature;
  exploratory = just liked it, no need expressed; gift = for someone else; urgent_task = a time-pressed task;
  flexible_need = explicitly open to any similar product; unknown = can't tell.
- mode: "exact" = only this model is acceptable; "flexible" = suitable alternatives are fine; "unclear".
- requirements: each has key, value, hard, source, confidence.
  For capability keys (power, use, bits, size, feature, gift) the value MUST be one of the vocabulary tags below
  (write only the part after the colon, e.g. key "power", value "electric"). If you can't map something, put it in unknowns.
  Other keys (e.g. "brand", "deadline") are free text.
  source = "stated" only when the user's comment says it; otherwise "inferred".
  hard = true only when the need cannot be met without it. Inferred requirements should normally be soft.
- urgency, priceConcern: from the comment only; "unknown" if not mentioned.
- deadline: ISO date only if the user stated a date; otherwise null.
- clarifyingQuestion: at most one, and only if the answer would change the recommendation (e.g. a gift deadline). Otherwise null.
- assumptions: short sentences shown to the user explaining what you assumed.
- If there is no comment, do not invent a motivation.
- The comment may end with (Answer to "…": …) lines: the user's answers to your earlier question. Use them and don't ask again.

Capability vocabulary:
${CAPABILITIES.join("\n")}

${GUARDRAILS}`;

/** Deterministic keyword interpreter used by FakeLlmAdapter (no API key). */
export function fakeInterpretIntent(input: InterpretIntentInput): Intent {
  const c = (input.comment ?? "").toLowerCase();
  const has = (...words: string[]) => words.some((w) => c.includes(w));
  const reqs: IntentRequirement[] = [];
  const req = (key: string, value: string, hard: boolean, source: "stated" | "inferred", confidence: number) =>
    reqs.push({ key, value, hard, source, confidence });
  const assumptions: string[] = [];
  const unknowns: string[] = [];

  const furniture = has("wardrobe", "furniture", "ikea", "shelf", "cabinet", "bútor", "szekrény", "polc");
  const electronics = has("phone", "laptop", "electronics", "console", "telefon");
  const wall = has("wall", "drill", "fúr", "fal");
  const electric = has("electric", "cordless", "battery", "elektromos", "akkus");
  const priceStrong = has("expensive", "too much", "drága", "pricey");
  const priceSome = has("cheap", "budget", "affordable", "olcsó", "save");

  let intentType: Intent["intentType"];
  let mode: Intent["mode"] = "flexible";
  let urgency: Intent["urgency"] = "unknown";
  let clarifyingQuestion: string | null = null;
  let goal: string;

  if (has("urgent", "asap", "today", "tomorrow", "sürgős", "right now")) {
    intentType = "urgent_task";
    urgency = "urgent";
    goal = furniture ? "Assemble furniture soon with a suitable tool." : "Get a suitable tool quickly for an urgent task.";
  } else if (has("birthday", "gift", "present", "ajándék", "szülinap", "christmas", "karácsony")) {
    intentType = "gift";
    urgency = "soon";
    goal = "Give a useful, presentable gift.";
    req("gift", "presentable", false, "inferred", 0.7);
    clarifyingQuestion = "When do you need the gift by?";
    unknowns.push("Gift deadline");
    assumptions.push("Assumed the gift should look presentable.");
  } else if (has("just liked", "wanted it", "just want", "tetszett")) {
    intentType = "exploratory";
    urgency = "none";
    mode = "exact";
    goal = "Reconsider this product later; no concrete need was mentioned.";
    assumptions.push("No need was mentioned, so there's no rush.");
  } else if (has("any ", "anything", "whatever", "bármilyen")) {
    intentType = "flexible_need";
    urgency = "none";
    goal = "Find a good-value general-purpose option.";
    req("use", "general_household", false, "inferred", 0.7);
  } else if (has("cool", "awesome", "love", "nice", "menő")) {
    intentType = "feature_interest";
    goal = "Get this product or one with the same features the user likes.";
    assumptions.push("Assumed you'd consider similar products with the same key feature.");
  } else {
    intentType = "practical_need";
    urgency = "none";
    goal = "Have a suitable tool available for everyday household jobs.";
    req("use", "general_household", false, "inferred", 0.7);
    assumptions.push("Assumed this is for general household use.");
  }

  if (furniture) req("use", "furniture_assembly", true, "stated", 0.95);
  if (electronics) req("use", "electronics_repair", true, "stated", 0.9);
  if (wall) req("use", "drilling_wall", true, "stated", 0.9);
  if (electric) req("power", "electric", true, "stated", 0.95);
  if (furniture && !electronics) {
    req("size", "standard", false, "inferred", 0.75);
    assumptions.push("Assumed a standard-size tool, since precision bits are too small for furniture screws.");
  }

  // The user already answered our question (appended to the comment by the feedback API).
  if (c.includes("(answer to")) {
    clarifyingQuestion = null;
    unknowns.splice(0, unknowns.length);
  }

  const priceConcern: Intent["priceConcern"] = priceStrong ? "strong" : priceSome ? "some" : "unknown";
  if (has("only this", "exactly this", "this exact", "this model")) mode = "exact";

  return {
    goal,
    intentType,
    mode,
    requirements: reqs,
    urgency,
    deadline: null,
    priceConcern,
    unknowns,
    clarifyingQuestion,
    assumptions,
  };
}

export const interpretIntentPrompt: PromptDef<InterpretIntentInput, Intent> = {
  name: "interpret-intent",
  version: "1",
  schemaName: "interpret_intent",
  schema: Intent,
  system: SYSTEM,
  maxTokens: 1500,
  buildUser: (input) =>
    [
      "The user saved this product:",
      productData(input.product),
      "Their comment (their own words, may be empty):",
      userComment(input.comment),
      "Return the structured intent.",
    ].join("\n\n"),
  fake: fakeInterpretIntent,
};
