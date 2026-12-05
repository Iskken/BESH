import Anthropic from "@anthropic-ai/sdk";
import type { GenerateArgs, LlmAdapter } from "./types";
import { toJsonSchema } from "./json-schema";
import { withValidationRetry } from "./validate";
import { logEvent } from "../log";

/** Anthropic: force a single tool call whose input_schema is the JSON Schema; read tool_use.input. */
export class AnthropicAdapter implements LlmAdapter {
  readonly provider = "anthropic" as const;
  private client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new Anthropic({ apiKey });
  }

  async generateStructured<T>(args: GenerateArgs<T>): Promise<T> {
    const inputSchema = toJsonSchema(args.schema) as Anthropic.Tool.InputSchema;
    return withValidationRetry(args.schema, args.user, async (user) => {
      const started = Date.now();
      const res = await this.client.messages.create({
        model: this.model,
        max_tokens: args.maxTokens ?? 2048,
        system: args.system,
        tools: [{ name: args.schemaName, description: `Return the ${args.schemaName} result.`, input_schema: inputSchema }],
        tool_choice: { type: "tool", name: args.schemaName },
        messages: [{ role: "user", content: user }],
      });
      logEvent("llm.call", {
        provider: this.provider,
        model: this.model,
        schema: args.schemaName,
        latencyMs: Date.now() - started,
        inputTokens: res.usage?.input_tokens,
        outputTokens: res.usage?.output_tokens,
      });
      const block = res.content.find((b) => b.type === "tool_use");
      if (!block || block.type !== "tool_use") throw new Error("Anthropic response had no tool_use block");
      return block.input;
    });
  }
}
