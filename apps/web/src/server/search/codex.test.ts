import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { codexFind, setCodexRunner } from "./codex";
import { SearchSpec } from "./spec";

afterEach(() => setCodexRunner(null));
const spec = SearchSpec.parse({ anchor: { title: "PocketBook Verse Pro Color, kék" } });

describe("Codex finder", () => {
  it("runs codex read-only with web search and a strict schema, and returns its candidates", async () => {
    let seen: string[] = [];
    let schema: Record<string, unknown> = {};
    setCodexRunner(async (args) => {
      seen = args;
      schema = JSON.parse(fs.readFileSync(args[args.indexOf("--output-schema") + 1], "utf8"));
      const answer = { candidates: [{ url: "https://www.pcx.hu/pocketbook", store: "PCX", title: "PocketBook Verse Pro Color", brand: "PocketBook", tier: "exact", must: [], prefer: [], reason: "Same model and colour." }] };
      fs.writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify(answer));
    });
    const r = await codexFind(spec, "");
    expect(seen.slice(0, 2)).toEqual(["--search", "exec"]);
    expect(seen.join(" ")).toContain("-s read-only");
    expect(schema).toMatchObject({ additionalProperties: false, required: ["candidates"] });
    expect(r.candidates).toMatchObject([{ url: "https://www.pcx.hu/pocketbook", tier: "exact", origin: "model" }]);
    expect(r.cited).toEqual(["https://www.pcx.hu/pocketbook"]);
  });

  it("fails clearly when Codex writes no answer, and leaves no temp folder", async () => {
    let dir = "";
    setCodexRunner(async (_args, cwd) => {
      dir = cwd;
    });
    await expect(codexFind(spec, "")).rejects.toThrow("Codex didn't write a JSON answer");
    expect(fs.existsSync(dir)).toBe(false);
  });
});
