import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests } from "../db";
import { createCapture } from "../captures";
import { setFetchDeps } from "../live/fetch";
import { setDataForSeoTransport } from "../live/dataforseo";
import { searchPlanPrompt, fakeSearchPlan, type SearchPlanOutput } from "../llm/prompts/agent-search-plan";
import { discover, liveProvider, trackedCandidates } from "../providers/live";
import { setQueryStagger } from "./finder";
import { loadSearchOutcomes } from "./discover";

/** Saved store pages (5 Dec 2026) behind a fake network; Google results and the agent's plan are faked. */
const page = (f: string) => fs.readFileSync(path.join(__dirname, "..", "live", "__fixtures__", f), "utf8");
const KONZOL = "https://www.konzolstudio.hu/garmin-venu-3-okosora-fekete-010-02784-01-191003";
const NOTEBOOK = "https://www.notebook.hu/garmin-venu-3s-okosora-francia-szurke-kremarany-szilikon-szijjal-505365-363039";

function world(googleFor: (q: string) => { url: string; title: string }[]) {
  const queries: string[] = [];
  setDataForSeoTransport(async (_endpoint, tasks) => {
    const q = String((tasks[0] as { keyword: string }).keyword).replace(/ -site:\S+/g, "");
    queries.push(q);
    return { status_code: 20000, tasks: [{ status_code: 20000, result: [{ items: googleFor(q).map((r) => ({ type: "organic", ...r, breadcrumb: null, description: null })) }] }] };
  });
  setFetchDeps({
    gapMs: 0,
    fetch: (async (input: string | URL) => {
      const url = String(input);
      const html = (b: string) => new Response(b, { status: 200, headers: { "content-type": "text/html" } });
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      if (url.startsWith(KONZOL)) return html(page("page-www.konzolstudio.hu.html"));
      if (url.startsWith(NOTEBOOK)) return html(page("page-www.notebook.hu.html"));
      return new Response("", { status: 404 });
    }) as typeof fetch,
  });
  return queries;
}

const plan = (p: Partial<SearchPlanOutput>): SearchPlanOutput => ({ sameProductQueries: [], alternativeQueries: [], excludeWords: [], productWords: [], must: [], avoidBrands: [], reason: "", ...p });
function agentPlans(p: Partial<SearchPlanOutput>) {
  searchPlanPrompt.fake = () => plan(p);
}

const saveFromAlza = (comment: string | null = null) =>
  createCapture({
    url: "https://www.alza.hu/garmin-venu-3-fekete-fekete-kerettel-szilikon-szijjal-d7897440.htm",
    title: "Garmin Venu 3 fekete, fekete kerettel, szilikon szíjjal",
    brand: "Garmin",
    gtin: "0753759314743",
    price: 134990,
    currency: "HUF",
    comment,
    extraction: {},
    idempotencyKey: `alza-venu3-${comment ?? "none"}`,
  });

beforeEach(async () => {
  await resetDbForTests();
  process.env.LLM_PROVIDER = "fake";
  delete process.env.LIVE_DISCOVERY;
  setQueryStagger(0);
});
afterEach(() => {
  setDataForSeoTransport(null);
  setFetchDeps(null);
  searchPlanPrompt.fake = fakeSearchPlan;
  delete process.env.LLM_PROVIDER;
});

describe("discovery with the product search (on save)", () => {
  it("runs the agent's queries for the same product and tracks what's found, with the price from the store page", async () => {
    const queries = world((q) => (q.includes("Venu 3S") ? [] : [{ url: KONZOL, title: "Garmin Venu 3 okosóra - Fekete" }]));
    agentPlans({ sameProductQueries: ["\"010-02784-01\"", "Garmin Venu 3 fekete okosóra -szíj"], reason: "The user wants this exact watch." });
    const r = await saveFromAlza();
    const sum = await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(sum).toMatchObject({ searched: true, exact: 1, alternatives: 0 });
    expect(queries).toEqual(["\"010-02784-01\"", "Garmin Venu 3 fekete okosóra -szíj"]);
    const tracked = await trackedCandidates(r.missionId);
    expect(tracked).toHaveLength(1);
    expect(tracked[0]).toMatchObject({ retailer: "konzolstudio.hu", matchConfidence: "gtin", source: "live", price: { amount: 131990 } });
  });

  it("tracks the agent's alternatives as alternatives, never as the same product", async () => {
    const queries = world((q) => (q.startsWith("Garmin Venu 3S") ? [{ url: NOTEBOOK, title: "GARMIN Venu 3S okosóra" }, { url: KONZOL, title: "Garmin Venu 3" }] : []));
    agentPlans({ sameProductQueries: ["Garmin Venu 3 okosóra"], alternativeQueries: ["Garmin Venu 3S okosóra"], productWords: ["okosóra"], reason: "Smaller sibling." });
    const r = await saveFromAlza("maybe something smaller");
    const sum = await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(queries).toContain("Garmin Venu 3S okosóra");
    expect(sum).toMatchObject({ exact: 0, alternatives: 1 });
    const tracked = await trackedCandidates(r.missionId);
    // The Venu 3 page that came back for the Venu 3S query is "not this model" there: not tracked as an alternative.
    expect(tracked.map((o) => [o.retailer, o.matchConfidence])).toEqual([["notebook.hu", null]]);
  });

  it("records what the search came to, so the item page can say it: found / nothing / failed", async () => {
    world((q) => (q.includes("fekete") ? [{ url: KONZOL, title: "Garmin Venu 3 okosóra - Fekete" }] : []));
    agentPlans({ sameProductQueries: ["Garmin Venu 3 fekete"] });
    const found = await saveFromAlza("a");
    await discover(found.missionId, { deadlineMs: Date.now() + 60_000 });
    expect((await loadSearchOutcomes([found.missionId])).get(found.missionId)).toMatchObject({ status: "found", sameStores: 1, alternatives: 0, pagesChecked: 1, problems: [] });

    world(() => [{ url: "https://www.example-shop.hu/blog/venu-3-teszt", title: "Garmin Venu 3 teszt" }]);
    agentPlans({ sameProductQueries: ["Garmin Venu 3 teszt"] });
    const nothing = await saveFromAlza("b");
    await discover(nothing.missionId, { deadlineMs: Date.now() + 60_000 });
    expect((await loadSearchOutcomes([nothing.missionId])).get(nothing.missionId)).toMatchObject({ status: "nothing", pagesChecked: 1 });

    setDataForSeoTransport(async () => {
      throw new Error("DataForSEO 40200: Payment required");
    });
    agentPlans({ sameProductQueries: ["Garmin Venu 3 failing query"] });
    const failed = await saveFromAlza("c");
    await expect(discover(failed.missionId, { deadlineMs: Date.now() + 60_000 })).rejects.toThrow("40200");
    expect((await loadSearchOutcomes([failed.missionId])).get(failed.missionId)).toMatchObject({ status: "failed", problems: ["search_errors"], detail: expect.stringContaining("40200") });
  });

  it("a pipeline run that starts while the item is being searched waits for the search (user edited the item)", async () => {
    world((q) => (q.includes("Venu 3S") ? [] : [{ url: KONZOL, title: "Garmin Venu 3 okosóra - Fekete" }]));
    agentPlans({});
    const r = await saveFromAlza();
    const first = liveProvider.search({ missionId: r.missionId });
    await new Promise((x) => setTimeout(x, 50)); // the first run has claimed the item and is searching
    const second = await liveProvider.search({ missionId: r.missionId });
    expect(second.map((o) => o.retailer)).toEqual(["konzolstudio.hu"]);
    expect((await first).map((o) => o.retailer)).toEqual(["konzolstudio.hu"]);
  });

  it("without an agent plan (agent failed), the product is searched by its own identifiers and name", async () => {
    const queries = world(() => []);
    agentPlans({});
    const r = await saveFromAlza();
    await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(queries[0]).toMatch(/^"(0)?753759314743"$/);
  });

  it("'Start tracking' with alternatives off: the agent is told, and no alternatives are searched", async () => {
    const queries = world(() => []);
    let told: boolean | null = null;
    searchPlanPrompt.fake = (i) => ((told = i.alternatives), plan({ sameProductQueries: ["Garmin Venu 3"], alternativeQueries: ["Polar Ignite 3"] }));
    const r = await saveFromAlza();
    const { getDb, schema } = await import("../db");
    const { eq } = await import("drizzle-orm");
    await (await getDb()).update(schema.missions).set({ trackConfig: { alternatives: false } }).where(eq(schema.missions.id, r.missionId));
    await discover(r.missionId, { deadlineMs: Date.now() + 60_000 });
    expect(told).toBe(false);
    expect(queries).toEqual(["Garmin Venu 3"]);
  });
});
