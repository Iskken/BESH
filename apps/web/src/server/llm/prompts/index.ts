import type { PromptDef } from "../prompt";
import { interpretIntentPrompt } from "./interpret-intent";
import { rankCandidatesPrompt } from "./rank-candidates";
import { explainRecommendationPrompt } from "./explain-recommendation";
import { crossMissionPrompt } from "./cross-mission";
import { searchQueryPrompt } from "./search-query";
import { prioritizePrompt } from "./agent-prioritize";
import { chatPrompt } from "./agent-chat";
import { checkinPrompt } from "./agent-checkin";
import { searchPlanPrompt } from "./agent-search-plan";
import { profilePrompt } from "./agent-profile";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ALL_PROMPTS: PromptDef<any, any>[] = [interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt, crossMissionPrompt, searchQueryPrompt, prioritizePrompt, chatPrompt, checkinPrompt, searchPlanPrompt, profilePrompt];

export { interpretIntentPrompt, rankCandidatesPrompt, explainRecommendationPrompt, crossMissionPrompt, searchQueryPrompt };
