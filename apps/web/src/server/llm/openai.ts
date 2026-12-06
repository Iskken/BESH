import OpenAI from "openai";
import type { GenerateArgs, LlmAdapter } from "./types";
import { toOpenAiStrictSchema } from "./json-schema";
import { withValidationRetry } from "./validate";
import { logEvent } from "../log";

/** Gemini's OpenAI-compatible endpoint (https://ai.google.dev/gemini-api/docs/openai). */
export const GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

/**
 * OpenAI: structured outputs with a strict JSON Schema response format.
 * Also serves Gemini through its OpenAI-compatible endpoint (provider "gemini").
 */
export class OpenAiAdapter implements LlmAdapter {
  readonly provider: "openai" | "gemini";
  private client: OpenAI;
  /** Tried in order when a model is out of quota (HTTP 429). */
  private fallbackModels: string[];
  /** Models that returned 429, and until when to skip them. */
  private exhausted = new Map<string, number>();

  constructor(
    apiKey: string,
    readonly model: string,
    opts: { provider?: "openai" | "gemini"; baseURL?: string; fallbackModels?: string[] } = {},
  ) {
    this.provider = opts.provider ?? "openai";
    this.fallbackModels = opts.fallbackModels ?? [];
    // Fail fast instead of hanging the agent: 45 s per request, no SDK retries (429s go to fallback models).
    this.client = new OpenAI({ apiKey, baseURL: opts.baseURL, timeout: 45_000, maxRetries: 0 });
  }

  /**
   * OpenAI reasoning models (gpt-5*, o-series) spend completion tokens on thinking before the answer: with a
   * prompt's small answer budget they used it all and returned no content. Ask for low effort, and give
   * the thinking its own room on top of the answer budget.
   */
  private reasoning(): { reasoning_effort?: "low" | "medium" | "high"; extraTokens: number } {
    const isReasoning = this.provider === "openai" && /^(gpt-5|o\d)/.test(this.model);
    if (!isReasoning) return { extraTokens: 0 };
    const envEffort = process.env.OPENAI_REASONING_EFFORT;
    const effort: "low" | "medium" | "high" = envEffort === "medium" || envEffort === "high" ? envEffort : "low";
    return { reasoning_effort: effort, extraTokens: 2000 };
  }

  async generateStructured<T>(args: GenerateArgs<T>): Promise<T> {
    const schema = toOpenAiStrictSchema(args.schema);
    const { extraTokens, ...reasoning } = this.reasoning();
    return withValidationRetry(args.schema, args.user, async (user) => {
      const started = Date.now();
      const res = await this.createWithFallback({
        max_completion_tokens: (args.maxTokens ?? 2048) + extraTokens,
        ...reasoning,
        messages: [
          { role: "system", content: args.system },
          { role: "user", content: user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: args.schemaName, schema, strict: true },
        },
      });
      logEvent("llm.call", {
        provider: this.provider,
        model: res.model ?? this.model,
        schema: args.schemaName,
        latencyMs: Date.now() - started,
        inputTokens: res.usage?.prompt_tokens,
        outputTokens: res.usage?.completion_tokens,
        cachedTokens: res.usage?.prompt_tokens_details?.cached_tokens ?? 0,
        reasoningTokens: res.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
      });
      const content = res.choices[0]?.message?.content;
      if (!content) throw new Error(`${this.provider} response had no content`);
      return JSON.parse(content);
    });
  }

  /** Call the primary model; on 429 (quota) or 5xx (overloaded) try the fallback models in order. */
  private async createWithFallback(body: Omit<OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, "model">) {
    const now = Date.now();
    const models = [this.model, ...this.fallbackModels].filter((m) => (this.exhausted.get(m) ?? 0) <= now);
    if (!models.length) models.push(this.model);
    let last: unknown;
    for (const model of models) {
      try {
        return await this.client.chat.completions.create({ ...body, model });
      } catch (e) {
        last = e;
        const status = (e as { status?: number }).status ?? 0;
        // 429 = out of quota (skip 10 min); 404 = model retired or not available to this key (skip 1 h);
        // 5xx = model overloaded (skip 1 min). Anything else is a real error.
        if (status !== 429 && status !== 404 && !(status >= 500 && status < 600)) throw e;
        this.exhausted.set(model, Date.now() + (status === 429 ? 10 : status === 404 ? 60 : 1) * 60_000);
        logEvent("llm.quota", { provider: this.provider, model, next: models[models.indexOf(model) + 1] ?? null });
      }
    }
    throw last;
  }
}
