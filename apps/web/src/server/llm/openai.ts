import OpenAI from "openai";
import type { GenerateArgs, LlmAdapter } from "./types";
import { toOpenAiStrictSchema } from "./json-schema";
import { withValidationRetry } from "./validate";
import { logEvent } from "../log";

/** OpenAI: structured outputs with a strict JSON Schema response format. */
export class OpenAiAdapter implements LlmAdapter {
  readonly provider = "openai" as const;
  private client: OpenAI;

  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new OpenAI({ apiKey });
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
      if (!content) throw new Error("OpenAI response had no content");
      return JSON.parse(content);
    });
  }
}
