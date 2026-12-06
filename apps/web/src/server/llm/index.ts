import type { LlmAdapter } from "./types";
import { AnthropicAdapter } from "./anthropic";
import { GEMINI_OPENAI_BASE_URL, OpenAiAdapter } from "./openai";
import { FakeLlmAdapter, type FakeHandler } from "./fake";
import { ALL_PROMPTS } from "./prompts";
import { logEvent } from "../log";

export type { LlmAdapter, GenerateArgs } from "./types";

type Env = Record<string, string | undefined>;

export const DEFAULT_MODELS = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-5-mini",
  // Stable Flash model. The rolling "gemini-flash-latest" alias hung on structured output (5 Dec 2026).
  gemini: "gemini-3.5-flash",
} as const;

export interface ProviderChoice {
  provider: "anthropic" | "openai" | "gemini" | "fake";
  reason: string;
}

/**
 * Choose the provider from env. LLM_PROVIDER wins when its key is present.
 * No LLM_PROVIDER → whichever key is set → otherwise fake.
 * A requested real provider without its key falls back to fake (and says so).
 */
export function chooseProvider(env: Env = process.env): ProviderChoice {
  const requested = (env.LLM_PROVIDER ?? "").trim().toLowerCase();
  const hasAnthropic = !!env.ANTHROPIC_API_KEY?.trim();
  const hasOpenAi = !!env.OPENAI_API_KEY?.trim();
  const hasGemini = !!env.GEMINI_API_KEY?.trim();
  if (requested === "fake") return { provider: "fake", reason: "LLM_PROVIDER=fake" };
  if (requested === "anthropic") {
    return hasAnthropic
      ? { provider: "anthropic", reason: "LLM_PROVIDER=anthropic" }
      : { provider: "fake", reason: "LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set" };
  }
  if (requested === "openai") {
    return hasOpenAi
      ? { provider: "openai", reason: "LLM_PROVIDER=openai" }
      : { provider: "fake", reason: "LLM_PROVIDER=openai but OPENAI_API_KEY is not set" };
  }
  if (requested === "gemini") {
    return hasGemini
      ? { provider: "gemini", reason: "LLM_PROVIDER=gemini" }
      : { provider: "fake", reason: "LLM_PROVIDER=gemini but GEMINI_API_KEY is not set" };
  }
  if (hasAnthropic) return { provider: "anthropic", reason: "ANTHROPIC_API_KEY is set" };
  if (hasOpenAi) return { provider: "openai", reason: "OPENAI_API_KEY is set" };
  if (hasGemini) return { provider: "gemini", reason: "GEMINI_API_KEY is set" };
  return { provider: "fake", reason: "no LLM API key is set" };
}

export function fakeAdapter(): FakeLlmAdapter {
  const handlers: Record<string, FakeHandler> = {};
  for (const p of ALL_PROMPTS) handlers[p.schemaName] = (input) => p.fake(input);
  return new FakeLlmAdapter(handlers);
}

const g = globalThis as unknown as { __lurkLlm?: LlmAdapter };

export function createLlm(env: Env = process.env): LlmAdapter {
  const choice = chooseProvider(env);
  const model = env.LLM_MODEL?.trim();
  if (choice.provider === "anthropic") {
    return new AnthropicAdapter(env.ANTHROPIC_API_KEY!, model || DEFAULT_MODELS.anthropic);
  }
  if (choice.provider === "openai") {
    return new OpenAiAdapter(env.OPENAI_API_KEY!, model || DEFAULT_MODELS.openai);
  }
  if (choice.provider === "gemini") {
    // Free-tier quotas are per model: fall back to other Flash models when one is exhausted.
    const fallbackModels = (env.LLM_FALLBACK_MODELS ?? "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-flash-lite-latest").split(",").map((m) => m.trim()).filter(Boolean);
    return new OpenAiAdapter(env.GEMINI_API_KEY!, model || DEFAULT_MODELS.gemini, { provider: "gemini", baseURL: GEMINI_OPENAI_BASE_URL, fallbackModels });
  }
  logEvent("llm.provider", { provider: "fake", reason: choice.reason });
  return fakeAdapter();
}

export function getLlm(): LlmAdapter {
  if (!g.__lurkLlm) g.__lurkLlm = createLlm();
  return g.__lurkLlm;
}

/** Tests / admin: swap the adapter. */
export function setLlm(adapter: LlmAdapter | undefined): void {
  g.__lurkLlm = adapter;
}
