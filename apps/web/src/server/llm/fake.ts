import type { GenerateArgs, LlmAdapter } from "./types";
import { validateOrThrow } from "./validate";
import { logEvent } from "../log";

export type FakeHandler = (input: unknown) => unknown;

/**
 * Deterministic adapter used when LLM_PROVIDER=fake (default for tests and when no key is set).
 * Each prompt registers a handler keyed by schemaName; outputs are schema-validated like real ones.
 */
export class FakeLlmAdapter implements LlmAdapter {
  readonly provider = "fake" as const;
  readonly model = "fake-deterministic";

  constructor(private readonly handlers: Record<string, FakeHandler>) {}

  async generateStructured<T>(args: GenerateArgs<T>): Promise<T> {
    const handler = this.handlers[args.schemaName];
    if (!handler) throw new Error(`FakeLlmAdapter has no handler for ${args.schemaName}`);
    const started = Date.now();
    const out = validateOrThrow(args.schema, handler(args.input));
    logEvent("llm.call", { provider: this.provider, schema: args.schemaName, latencyMs: Date.now() - started });
    return out;
  }
}
