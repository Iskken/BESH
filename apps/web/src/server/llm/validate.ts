import type { z } from "zod";
import { LlmValidationError } from "./types";

export function validateOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
  throw new LlmValidationError("LLM output failed schema validation", issues);
}

/**
 * Call once; on a validation failure retry once with the error appended (architecture §7.1).
 * A second failure throws, and the caller falls back.
 */
export async function withValidationRetry<T>(
  schema: z.ZodType<T>,
  user: string,
  call: (user: string) => Promise<unknown>,
): Promise<T> {
  try {
    return validateOrThrow(schema, await call(user));
  } catch (e) {
    if (!(e instanceof LlmValidationError)) throw e;
    const retryUser = `${user}\n\nYour previous output failed validation: ${e.issues}\nReturn output that matches the schema exactly.`;
    return validateOrThrow(schema, await call(retryUser));
  }
}
