import { z } from "zod";
import { GUARDRAILS, productData, type PromptDef } from "../prompt";

export const CrossMissionOutput = z.object({
  insights: z.array(
    z.object({
      type: z.enum(["overlap", "duplicate", "priority", "conflict", "shipping_combo"]),
      missionIds: z.array(z.string()).min(2),
      offerId: z.string().nullable(),
      rationale: z.string(),
      assumption: z.string(),
      confirmQuestion: z.string().nullable(),
    }),
  ),
});
export type CrossMissionOutput = z.infer<typeof CrossMissionOutput>;

export interface CrossMissionInput {
  missions: {
    missionId: string;
    title: string;
    goal: string;
    /** Capability tags the mission must have (hard requirements, else the saved product's use/power tags). */
    needs: string[];
    hardRequirements: string[];
    identity: string; // normalised brand+model or URL, for duplicate detection
    capturePriceKnown: boolean;
    topCandidates: { offerId: string; capabilities: string[] }[];
  }[];
  bundles: { offerId: string; title: string; category: string; capabilities: string[] }[];
}

const SYSTEM = `You are Lurk's cross-mission analyst. The user has several open purchasing missions. Look at them as a portfolio.
Find:
- overlap: one offer (usually a bundle or set from the list) could satisfy the needs of two or more missions;
- duplicate: two missions are for the same product or the same need;
- priority / conflict: missions that compete or contradict each other.
Only propose an offerId from the offers given. Never compute or state money; code does all arithmetic.
Always state the assumption behind an overlap (e.g. "assumes you planned to buy all of these") and give a confirmQuestion
that checks it (e.g. "Were you planning to buy all of these?"). Return an empty list if nothing is meaningful.

${GUARDRAILS}`;

/** Deterministic analysis used by FakeLlmAdapter: duplicates by identity; the largest group a single bundle covers. */
export function fakeCrossMission(input: CrossMissionInput): CrossMissionOutput {
  const insights: CrossMissionOutput["insights"] = [];
  const byIdentity = new Map<string, string[]>();
  for (const m of input.missions) {
    if (!m.identity) continue;
    byIdentity.set(m.identity, [...(byIdentity.get(m.identity) ?? []), m.missionId]);
  }
  for (const ids of byIdentity.values()) {
    if (ids.length >= 2) {
      insights.push({
        type: "duplicate",
        missionIds: ids,
        offerId: null,
        rationale: "You saved the same product more than once, with different reasons.",
        assumption: "Assumes one of these would cover all the reasons you gave.",
        confirmQuestion: "Did you mean to buy this more than once?",
      });
    }
  }
  const withNeeds = input.missions.filter((m) => m.needs.length > 0);
  let best: { offerId: string; ids: string[]; title: string } | null = null;
  for (const b of input.bundles) {
    const caps = new Set(b.capabilities);
    const covered = withNeeds.filter((m) => m.needs.every((n) => caps.has(n)));
    const distinct = new Set(covered.map((m) => m.identity || m.missionId));
    if (covered.length >= 2 && distinct.size >= 2 && (!best || covered.length > best.ids.length)) {
      best = { offerId: b.offerId, ids: covered.map((m) => m.missionId), title: b.title };
    }
  }
  if (best) {
    const n = best.ids.length;
    insights.push({
      type: "overlap",
      missionIds: best.ids,
      offerId: best.offerId,
      rationale: `${best.title} covers what ${n === 2 ? "both" : `all ${n}`} of these missions need, so one purchase could replace ${n}.`,
      assumption: `Assumes you planned to buy all ${n} items. If they were alternatives to each other, this is not a saving.`,
      confirmQuestion: n === 2 ? "Were you planning to buy both?" : `Were you planning to buy all ${n}?`,
    });
  }
  return { insights };
}

export const crossMissionPrompt: PromptDef<CrossMissionInput, CrossMissionOutput> = {
  name: "cross-mission",
  version: "1",
  schemaName: "cross_mission",
  schema: CrossMissionOutput,
  system: SYSTEM,
  maxTokens: 2000,
  buildUser: (input) =>
    ["Open missions:", productData(input.missions), "Multi-capability offers (bundles and sets) you may propose:", productData(input.bundles)].join("\n\n"),
  fake: fakeCrossMission,
};
