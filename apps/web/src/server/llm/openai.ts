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

  constructor(
    apiKey: string,
    readonly model: string,
    opts: { provider?: "openai" | "gemini"; baseURL?: string } = {},
  ) {
    this.provider = opts.provider ?? "openai";
    // Fail fast instead of hanging the agent: one retry, 45 s per request.
    this.client = new OpenAI({ apiKey, baseURL: opts.baseURL, timeout: 45_000, maxRetries: 1 });
  }

  async generateStructured<T>(args: GenerateArgs<T>): Promise<T> {
    const schema = toOpenAiStrictSchema(args.schema);
    return withValidationRetry(args.schema, args.user, async (user) => {
      const started = Date.now();
      const res = await this.client.chat.completions.create({
        model: this.model,
        max_completion_tokens: args.maxTokens ?? 2048,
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
        model: this.model,
        schema: args.schemaName,
        latencyMs: Date.now() - started,
        inputTokens: res.usage?.prompt_tokens,
        outputTokens: res.usage?.completion_tokens,
      });
      const content = res.choices[0]?.message?.content;
      if (!content) throw new Error(`${this.provider} response had no content`);
      return JSON.parse(content);
    });
  }
}
