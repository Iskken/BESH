import type { PromptDef } from "../prompt";
import { interpretIntentPrompt } from "./interpret-intent";
import { rankCandidatesPrompt } from "./rank-candidates";
import { explainRecommendationPrompt } from "./explain-recommendation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ALL_PROMPTS: PromptDef<any, any>[] = [interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt];

export { interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt };
