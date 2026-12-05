import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests, schema } from "../db";
import { dataForSeoSearchWeb, mapDataForSeoOrganic, resolveOrganic, setDataForSeoTransport } from "./dataforseo";

const GOTO = (n: number) => `https://google.com/goto?url=CAES${n}&gsessionid=x`;
const organic = (url: string, title: string, breadcrumb: string | null = null) => ({ type: "organic", url, title, breadcrumb, description: null, domain: "google.com" });
const serp = (items: unknown[], status = 20000, message = "Ok.") => ({ status_code: 20000, tasks: [{ status_code: status, status_message: message, result: status === 20000 ? [{ items }] : null }] });

beforeEach(async () => {
  await resetDbForTests();
});
afterEach(() => setDataForSeoTransport(null));

describe("mapDataForSeoOrganic", () => {
  it("takes organic items; for Google goto links the host comes from the breadcrumb", () => {
    const rows = mapDataForSeoOrganic(
      serp([
        organic(GOTO(1), "Garmin Venu 3 Fekete / Fekete", "https://www.gps.hu › Sport- és okosóra › Garmin"),
        organic("https://www.pcx.hu/garmin-venu-3", "Garmin Venu 3 - PCX"),
        { type: "images", url: "https://x.hu/i.jpg" },
      ]),
    );
    expect(rows).toEqual([
      { link: GOTO(1), host: "www.gps.hu", title: "Garmin Venu 3 Fekete / Fekete", snippet: undefined },
      { link: "https://www.pcx.hu/garmin-venu-3", host: "www.pcx.hu", title: "Garmin Venu 3", snippet: undefined },
    ]);
  });
  it("a failed task (40101) and no results (40102) are errors, so they get retried", () => {
    expect(() => mapDataForSeoOrganic(serp([], 40101, "Internal SE Server Error."))).toThrow("DataForSEO 40101");
    expect(() => mapDataForSeoOrganic(serp([], 40102, "No Search Results."))).toThrow("DataForSEO 40102");
  });
});

describe("resolveOrganic", () => {
  it("converts goto links, skips comparison and non-store hosts before converting, strips trackers", async () => {
    const asked: string[][] = [];
    setDataForSeoTransport(async (_endpoint, tasks) => {
      const urls = (tasks[0] as { goto_urls: string[] }).goto_urls;
      asked.push(urls);
      const target: Record<string, string | null> = {
        [GOTO(1)]: "https://www.bestbyte.hu/okosora/garmin-venu-3s-zsalya-okosora-p382721.html?srsltid=abc",
        [GOTO(2)]: null,
      };
      return { status_code: 20000, tasks: [{ status_code: 20000, result: urls.map((goto) => ({ goto, url: target[goto] ?? null })) }] };
    });
    const out = await resolveOrganic([
      { link: GOTO(1), host: "www.bestbyte.hu", title: "https://www.bestbyte.hu/okosora/garmin-venu-3s-zsa..." },
      { link: GOTO(2), host: "www.emag.hu", title: "Garmin Venu 3" },
      { link: GOTO(3), host: "www.arukereso.hu", title: "Garmin Venu 3 árak" },
      { link: GOTO(4), host: "www.youtube.com", title: "Venu 3 bemutató" },
      { link: GOTO(5), host: null, title: "Venu 3 teszt" },
    ]);
    expect(asked.flat()).toEqual([GOTO(1), GOTO(2)]);
    // The URL-as-title is replaced by a name from the link; the unresolved one is left out.
    expect(out).toEqual([{ url: "https://www.bestbyte.hu/okosora/garmin-venu-3s-zsalya-okosora-p382721.html", title: expect.stringMatching(/garmin venu 3s/i) }]);
  });
});

describe("dataForSeoSearchWeb", () => {
  it("retries transient errors, caches the store links and counts one call", async () => {
    let searches = 0;
    setDataForSeoTransport(async (endpoint) => {
      if (endpoint.includes("goto_url_converter")) throw new Error("not expected");
      searches++;
      return searches === 1 ? serp([], 40101, "Internal SE Server Error.") : serp([organic("https://www.pcx.hu/garmin-venu-3", "Garmin Venu 3")]);
    });
    const first = await dataForSeoSearchWeb("Garmin Venu 3 ár");
    const again = await dataForSeoSearchWeb("Garmin Venu 3 ár");
    expect(first).toEqual([{ url: "https://www.pcx.hu/garmin-venu-3", title: "Garmin Venu 3" }]);
    expect(again).toEqual(first);
    expect(searches).toBe(2);
    const db = await getDb();
    const usage = await db.select().from(schema.serpUsage);
    expect(usage.find((u) => u.month.startsWith("dataforseo:"))?.calls).toBe(1);
  });

  it("'no results' is retried; when it repeats, the answer is empty (not an error)", async () => {
    let calls = 0;
    setDataForSeoTransport(async () => {
      calls++;
      return calls < 2 ? serp([], 40102, "No Search Results.") : serp([organic("https://www.pcx.hu/x", "Garmin Venu 3")]);
    });
    expect(await dataForSeoSearchWeb("Venu 3 ár")).toHaveLength(1);
    setDataForSeoTransport(async () => serp([], 40102, "No Search Results."));
    expect(await dataForSeoSearchWeb("nothing at all")).toEqual([]);
  });

  it("a search that keeps failing gives its budget back", async () => {
    setDataForSeoTransport(async () => serp([], 40101, "Internal SE Server Error."));
    await expect(dataForSeoSearchWeb("Garmin Venu 3 ár")).rejects.toThrow("DataForSEO 40101");
    const db = await getDb();
    const usage = await db.select().from(schema.serpUsage);
    expect(usage.find((u) => u.month.startsWith("dataforseo:"))?.calls).toBe(0);
  });
});
