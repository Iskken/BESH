import type { z } from "zod";

export interface GenerateArgs<T> {
  schema: z.ZodType<T>;
  schemaName: string;
  system: string;
  user: string;
  maxTokens?: number;
  /**
   * The prompt's structured input. Real adapters ignore it; the FakeLlmAdapter
   * uses it to build deterministic outputs without parsing prompt text.
   */
  input?: unknown;
}

/** Provider-agnostic adapter (architecture §7.1). */
export interface LlmAdapter {
  readonly provider: "anthropic" | "openai" | "gemini" | "fake";
  readonly model: string;
  generateStructured<T>(args: GenerateArgs<T>): Promise<T>;
}

export class LlmValidationError extends Error {
  constructor(
    message: string,
    public readonly issues: string,
  ) {
    super(message);
    this.name = "LlmValidationError";
  }
}
