import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { PromptDef } from "./prompt";
import { getLlm } from "./index";
import { getDb, schema } from "../db";
import { logEvent } from "../log";
import { nowIso } from "../ids";

export interface PromptResult<O> {
  output: O;
  /** True when the LLM failed (twice) and the caller's fallback was used. */
  fallbackUsed: boolean;
  cached: boolean;
  provider: string;
}

function cacheEnabled(): boolean {
  return (process.env.LLM_CACHE ?? "on").toLowerCase() !== "off";
}

export function cacheKey(name: string, version: string, model: string, input: unknown): string {
  return createHash("sha256").update(JSON.stringify([name, version, model, input])).digest("hex");
}

/**
 * Run a prompt: cache lookup → adapter (validation retry inside) → post-check → cache write.
 * Any failure returns the fallback with fallbackUsed=true (architecture §7.3).
 */
export async function runPrompt<I, O>(
  prompt: PromptDef<I, O>,
  input: I,
  opts: { fallback: () => O; postCheck?: (o: O) => string | null },
): Promise<PromptResult<O>> {
  const llm = getLlm();
  const useCache = prompt.cache !== false && cacheEnabled() && llm.provider !== "fake";
  const key = cacheKey(prompt.name, prompt.version, `${llm.provider}:${llm.model}`, input);
  const db = await getDb();

  if (useCache) {
    const [hit] = await db.select().from(schema.llmCache).where(eq(schema.llmCache.key, key)).limit(1);
    if (hit) {
      const parsed = prompt.schema.safeParse(hit.response);
      if (parsed.success && !opts.postCheck?.(parsed.data)) {
        logEvent("llm.cache_hit", { prompt: prompt.name, version: prompt.version });
        return { output: parsed.data, fallbackUsed: false, cached: true, provider: llm.provider };
      }
    }
  }

  try {
    const output = await llm.generateStructured({
      schema: prompt.schema,
      schemaName: prompt.schemaName,
      system: prompt.system,
      user: prompt.buildUser(input),
      maxTokens: prompt.maxTokens,
      input,
    });
    const problem = opts.postCheck?.(output);
    if (problem) throw new Error(`post-check failed: ${problem}`);
    if (useCache) {
      await db
        .insert(schema.llmCache)
        .values({
          key,
          promptName: prompt.name,
          promptVersion: prompt.version,
          model: `${llm.provider}:${llm.model}`,
          response: output as unknown as object,
          createdAt: nowIso(),
        })
        .onConflictDoNothing();
    }
    return { output, fallbackUsed: false, cached: false, provider: llm.provider };
  } catch (e) {
    logEvent("llm.fallback", { prompt: prompt.name, version: prompt.version, error: (e as Error).message });
    return { output: opts.fallback(), fallbackUsed: true, cached: false, provider: llm.provider };
  }
}
