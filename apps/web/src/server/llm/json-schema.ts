import { z } from "zod";

type Json = Record<string, unknown>;

/** Zod → JSON Schema (Zod 4 built-in converter). */
export function toJsonSchema(schema: z.ZodType): Json {
  const js = z.toJSONSchema(schema, { io: "output", unrepresentable: "any" }) as Json;
  delete js.$schema;
  return js;
}

const OPENAI_UNSUPPORTED = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minItems", "maxItems", "minLength", "maxLength", "format", "pattern", "default"];

/**
 * OpenAI strict structured outputs: every object needs additionalProperties:false and
 * every property listed in `required`. Range keywords are stripped (Zod re-validates).
 */
export function toOpenAiStrictSchema(schema: z.ZodType): Json {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== "object") return node;
    const out: Json = {};
    for (const [k, v] of Object.entries(node as Json)) {
      if (OPENAI_UNSUPPORTED.includes(k)) continue;
      out[k] = walk(v);
    }
    if (out.type === "object" && out.properties && typeof out.properties === "object") {
      out.additionalProperties = false;
      out.required = Object.keys(out.properties as Json);
    }
    return out;
  };
  return walk(toJsonSchema(schema)) as Json;
}
