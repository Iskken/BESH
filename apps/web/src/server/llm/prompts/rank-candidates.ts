import { z } from "zod";
import { formatTotal, type Total } from "@lurk/shared";
import { GUARDRAILS, productData, type PromptDef } from "../prompt";

export const RankOutput = z.object({
  ranked: z.array(
    z.object({
      offerId: z.string(),
      softFit: z.number().min(0).max(1),
      tradeoffs: z.array(z.string()),
      unknowns: z.array(z.string()),
    }),
  ),
});
export type RankOutput = z.infer<typeof RankOutput>;

export interface RankInput {
  goal: string;
  intentType: string;
  priceConcern: string;
  requirements: { tag: string; hard: boolean; source: string }[];
  original: { title: string; capabilities: string[] };
  offers: {
    id: string;
    title: string;
    category: string;
    capabilities: string[];
    specs: Record<string, unknown>;
    fit: string;
    unverifiedRequirements: string[];
    total: Total;
  }[];
}

const SYSTEM = `You are Lurk's candidate ranker. All offers given to you already passed a hard-requirement filter in code.
Score each offer's soft fit for the user's need (0..1), list concrete trade-offs versus the product they originally saved,
and list unknowns (things the data doesn't say). Judge suitability for the NEED, not cheapness — code breaks ties on price.
Return every offer ID you were given exactly once, and no other IDs.
Trade-offs and unknowns are short phrases (e.g. "manual, not electric", "no carrying case", "torque not stated").

${GUARDRAILS}`;

const LABELS: Record<string, string> = {
  "power:electric": "electric drive",
  "power:cordless_drill": "drill function",
  "feature:usb_c": "USB-C charging",
  "feature:torque_adjustable": "adjustable torque",
  "feature:case_included": "carrying case",
  "gift:presentable": "gift-ready presentation",
  "size:precision": "precision bits",
};

/** Deterministic ranking used by FakeLlmAdapter. */
export function fakeRank(input: RankInput): RankOutput {
  const soft = input.requirements.filter((r) => !r.hard).map((r) => r.tag);
  const priceSensitive = input.priceConcern === "some" || input.priceConcern === "strong";
  const byPrice = [...input.offers].sort((a, b) => a.total.known.amount - b.total.known.amount).map((o) => o.id);
  const n = Math.max(1, input.offers.length);
  return {
    ranked: input.offers.map((o) => {
      const caps = new Set(o.capabilities);
      const softHits = soft.filter((t) => caps.has(t)).length;
      const priceBonus = priceSensitive ? 0.2 * (1 - byPrice.indexOf(o.id) / n) : 0;
      const raw = 0.45 + 0.15 * softHits + priceBonus - 0.15 * o.unverifiedRequirements.length;
      const tradeoffs = input.original.capabilities
        .filter((c) => LABELS[c] && !caps.has(c) && c !== "size:precision")
        .map((c) => `no ${LABELS[c]}`);
      if (caps.has("power:manual") && !caps.has("power:electric") && input.original.capabilities.includes("power:electric")) {
        tradeoffs.splice(tradeoffs.indexOf("no electric drive"), 1);
        tradeoffs.unshift("manual, not electric");
      }
      const unknowns = [...o.unverifiedRequirements.map((u) => `${u} not confirmed by the listing`)];
      if (o.total.missing.length) unknowns.push(`${o.total.missing.join(", ")} cost`);
      return { offerId: o.id, softFit: Math.round(Math.min(1, Math.max(0, raw)) * 100) / 100, tradeoffs: tradeoffs.slice(0, 3), unknowns };
    }),
  };
}

export const rankCandidatesPrompt: PromptDef<RankInput, RankOutput> = {
  name: "rank-candidates",
  version: "1",
  schemaName: "rank_candidates",
  schema: RankOutput,
  system: SYSTEM,
  maxTokens: 2500,
  buildUser: (input) =>
    [
      `User's goal: ${input.goal}`,
      `Intent type: ${input.intentType}; price concern: ${input.priceConcern}`,
      `Requirements (tag, hard/soft, stated/inferred):\n${input.requirements.map((r) => `- ${r.tag} (${r.hard ? "hard" : "soft"}, ${r.source})`).join("\n") || "- none"}`,
      "Product they originally saved:",
      productData(input.original),
      "Offers to rank (totals are for context only; never repeat them):",
      productData(input.offers.map((o) => ({ ...o, total: formatTotal(o.total) }))),
    ].join("\n\n"),
  fake: fakeRank,
};
