import type { PromptDef } from "../prompt";
import { interpretIntentPrompt } from "./interpret-intent";
import { rankCandidatesPrompt } from "./rank-candidates";
import { explainRecommendationPrompt } from "./explain-recommendation";
import { crossMissionPrompt } from "./cross-mission";
import { prioritizePrompt } from "./agent-prioritize";
import { chatPrompt } from "./agent-chat";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ALL_PROMPTS: PromptDef<any, any>[] = [interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt, crossMissionPrompt, prioritizePrompt, chatPrompt];

export { interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt, crossMissionPrompt };
