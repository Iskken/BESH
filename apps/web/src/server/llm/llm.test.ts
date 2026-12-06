import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { Intent } from "@lurk/shared";
import { chooseProvider, fakeAdapter, setLlm } from "./index";
import { toOpenAiStrictSchema } from "./json-schema";
import { withValidationRetry } from "./validate";
import { runPrompt } from "./run";
import { interpretIntentPrompt } from "./prompts/interpret-intent";
import { interpretIntent } from "../pipeline/intent";
import { DEMO_PRODUCT, SPEC_COMMENTS } from "../demo";
import { getDb, resetDbForTests, schema } from "../db";
import type { LlmAdapter } from "./types";
import type { PromptDef } from "./prompt";

beforeEach(async () => {
  await resetDbForTests();
  setLlm(fakeAdapter());
});

describe("provider choice", () => {
  it("defaults to fake without keys", async () => {
    expect(chooseProvider({}).provider).toBe("fake");
  });
  it("falls back to fake when the requested provider has no key", async () => {
    expect(chooseProvider({ LLM_PROVIDER: "anthropic" }).provider).toBe("fake");
  });
  it("picks the provider whose key is set", async () => {
    expect(chooseProvider({ OPENAI_API_KEY: "x" }).provider).toBe("openai");
    expect(chooseProvider({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "x" }).provider).toBe("anthropic");
    expect(chooseProvider({ LLM_PROVIDER: "fake", ANTHROPIC_API_KEY: "x" }).provider).toBe("fake");
    expect(chooseProvider({ GEMINI_API_KEY: "x" }).provider).toBe("gemini");
    expect(chooseProvider({ LLM_PROVIDER: "gemini" }).provider).toBe("fake");
  });
});

describe("json schema", () => {
  it("makes OpenAI strict schemas (all required, no extra props)", async () => {
    const js = toOpenAiStrictSchema(Intent) as { required: string[]; additionalProperties: boolean };
    expect(js.additionalProperties).toBe(false);
    expect(js.required).toContain("clarifyingQuestion");
    expect(JSON.stringify(js)).not.toContain("minimum");
  });
});

describe("validation retry", () => {
  it("retries once with the error appended, then succeeds", async () => {
    const calls: string[] = [];
    const out = await withValidationRetry(z.object({ a: z.number() }), "u", async (user) => {
      calls.push(user);
      return calls.length === 1 ? { a: "nope" } : { a: 1 };
    });
    expect(out).toEqual({ a: 1 });
    expect(calls[1]).toContain("failed validation");
  });

  it("throws after the second failure", async () => {
    await expect(withValidationRetry(z.object({ a: z.number() }), "u", async () => ({ a: "x" }))).rejects.toThrow();
  });
});

describe("runPrompt", () => {
  it("uses the fallback when the adapter fails", async () => {
    const broken: LlmAdapter = {
      provider: "anthropic",
      model: "m",
      generateStructured: async () => {
        throw new Error("boom");
      },
    };
    setLlm(broken);
    const r = await runPrompt(interpretIntentPrompt, { product: { title: "t", brand: null, model: null, retailerHost: null }, comment: "x" }, {
      fallback: () => ({ ...interpretIntentPrompt.fake({ product: { title: "t", brand: null, model: null, retailerHost: null }, comment: null }), goal: "FALLBACK" }),
    });
    expect(r.fallbackUsed).toBe(true);
    expect(r.output.goal).toBe("FALLBACK");
  });

  it("caches real-provider responses", async () => {
    let n = 0;
    const counting: LlmAdapter = {
      provider: "anthropic",
      model: "m",
      generateStructured: async (args) => {
        n++;
        return args.schema.parse(interpretIntentPrompt.fake(args.input as never));
      },
    };
    setLlm(counting);
    process.env.LLM_CACHE = "on";
    const input = { product: { title: "t", brand: null, model: null, retailerHost: null }, comment: "I need it urgently" };
    await runPrompt(interpretIntentPrompt, input, { fallback: () => { throw new Error(); } });
    const second = await runPrompt(interpretIntentPrompt, input, { fallback: () => { throw new Error(); } });
    process.env.LLM_CACHE = "off";
    expect(n).toBe(1);
    expect(second.cached).toBe(true);
  });

  it("skips llm_cache reads and writes when prompt.cache is false", async () => {
    let n = 0;
    const counting: LlmAdapter = {
      provider: "anthropic",
      model: "m",
      generateStructured: async (args) => {
        n++;
        return args.schema.parse(interpretIntentPrompt.fake(args.input as never));
      },
    };
    setLlm(counting);
    process.env.LLM_CACHE = "on";
    const noCachePrompt: PromptDef<Parameters<typeof interpretIntentPrompt.buildUser>[0], ReturnType<typeof interpretIntentPrompt.fake>> = {
      ...interpretIntentPrompt,
      cache: false,
    };
    const input = { product: { title: "t", brand: null, model: null, retailerHost: null }, comment: "I need it urgently" };
    const first = await runPrompt(noCachePrompt, input, { fallback: () => { throw new Error(); } });
    const second = await runPrompt(noCachePrompt, input, { fallback: () => { throw new Error(); } });
    process.env.LLM_CACHE = "off";
    expect(n).toBe(2);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(false);
    const rows = await (await getDb()).select().from(schema.llmCache);
    expect(rows).toHaveLength(0);
  });
});

describe("fake intent over the six spec comments (§7.4)", () => {
  async function run(i: number) {
    return (await interpretIntent({ ...DEMO_PRODUCT, rawComment: SPEC_COMMENTS[i] })).intent;
  }
  const caps = (intent: Intent) => intent.requirements.map((r) => `${r.key}:${r.value}`);

  it("produces six materially different interpretations", async () => {
    const all = await Promise.all(SPEC_COMMENTS.map((_, i) => run(i)));
    expect(new Set(all.map((x) => x.intentType)).size).toBe(6);
  });
  it("practical need", async () => {
    const x = await run(0);
    expect(x.intentType).toBe("practical_need");
    expect(x.mode).toBe("flexible");
    expect(caps(x)).toContain("use:general_household");
  });
  it("feature interest → power:electric hard, stated", async () => {
    const x = await run(1);
    expect(x.intentType).toBe("feature_interest");
    expect(x.requirements.find((r) => r.key === "power")).toMatchObject({ value: "electric", hard: true, source: "stated" });
  });
  it("exploratory", async () => {
    const x = await run(2);
    expect(x.intentType).toBe("exploratory");
    expect(x.urgency).toBe("none");
  });
  it("gift asks for the deadline", async () => {
    const x = await run(3);
    expect(x.intentType).toBe("gift");
    expect(x.clarifyingQuestion).toBeTruthy();
  });
  it("urgent wardrobe → furniture hard + strong price concern", async () => {
    const x = await run(4);
    expect(x.intentType).toBe("urgent_task");
    expect(x.priceConcern).toBe("strong");
    expect(x.requirements.find((r) => r.value === "furniture_assembly")?.hard).toBe(true);
  });
  it("flexible need", async () => {
    const x = await run(5);
    expect(x.intentType).toBe("flexible_need");
  });
  it("no comment → exact, unknown, no LLM motivation", async () => {
    const { intent } = await interpretIntent({ ...DEMO_PRODUCT, rawComment: null });
    expect(intent.intentType).toBe("unknown");
    expect(intent.mode).toBe("exact");
  });
});
