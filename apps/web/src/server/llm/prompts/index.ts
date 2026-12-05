import type { PromptDef } from "../prompt";
import { interpretIntentPrompt } from "./interpret-intent";
import { rankCandidatesPrompt } from "./rank-candidates";
import { explainRecommendationPrompt } from "./explain-recommendation";
import { crossMissionPrompt } from "./cross-mission";
import { searchQueryPrompt } from "./search-query";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ALL_PROMPTS: PromptDef<any, any>[] = [interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt, crossMissionPrompt, searchQueryPrompt];

export { interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt, crossMissionPrompt, searchQueryPrompt };
