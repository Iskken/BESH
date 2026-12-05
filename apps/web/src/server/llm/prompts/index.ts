import type { PromptDef } from "../prompt";
import { interpretIntentPrompt } from "./interpret-intent";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ALL_PROMPTS: PromptDef<any, any>[] = [interpretIntentPrompt];

export { interpretIntentPrompt };
