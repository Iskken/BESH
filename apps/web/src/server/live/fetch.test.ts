import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fetchProductPage, parseRobots, robotsAllows, setFetchDeps, USER_AGENT } from "./fetch";

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");

type Route = (init: RequestInit) => Response;
/** Fake fetch: routes by full URL; records every request. */
function fakeNet(routes: Record<string, Route>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, headers: (init.headers ?? {}) as Record<string, string> });
    const r = routes[url];
    if (!r) return new Response("", { status: 404 });
    return r(init);
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}
const html = (body: string, headers: Record<string, string> = {}) => () => new Response(body, { status: 200, headers: { "content-type": "text/html", ...headers } });
const status = (s: number, headers: Record<string, string> = {}) => () => new Response(s === 304 ? null : "", { status: s, headers });

afterEach(() => setFetchDeps(null));

describe("robots.txt", () => {
  const txt = "User-agent: *\nDisallow: /cart\nDisallow: /search*\nAllow: /search/garmin$\n\nUser-agent: MJ12bot\nDisallow: /\n";
  it("uses the * group and the longest matching rule", () => {
    const r = parseRobots(txt);
    expect(robotsAllows(r, "/termek/venu-3")).toBe(true);
    expect(robotsAllows(r, "/cart/1")).toBe(false);
    expect(robotsAllows(r, "/search?q=x")).toBe(false);
    expect(robotsAllows(r, "/search/garmin")).toBe(true);
  });
  it("a group naming another bot doesn't apply to us", () => {
    expect(robotsAllows(parseRobots("User-agent: MJ12bot\nDisallow: /\n"), "/x")).toBe(true);
  });
  it("a group naming us applies", () => {
    expect(robotsAllows(parseRobots("User-agent: *\nAllow: /\n\nUser-agent: LurkBot\nDisallow: /\n"), "/x")).toBe(false);
  });
});

describe("fetchProductPage", () => {
  const page = "https://www.notebook.hu/garmin-venu-3s";
  const robotsOk = { "https://www.notebook.hu/robots.txt": status(404) };

  it("parses a store page with the generic user agent", async () => {
    const net = fakeNet({ ...robotsOk, [page]: html(fixture("page-www.notebook.hu.html"), { etag: '"v1"' }) });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    const r = await fetchProductPage(page);
    expect(r).toMatchObject({ ok: true, notModified: false, etag: '"v1"' });
    if (r.ok && !r.notModified) expect(r.product.price).toBe(129900);
    expect(net.calls.every((c) => c.headers["User-Agent"] === USER_AGENT)).toBe(true);
  });

  it("sends conditional headers and reports 304 as not modified", async () => {
    const net = fakeNet({ ...robotsOk, [page]: status(304) });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    expect(await fetchProductPage(page, { etag: '"v1"', lastModified: "Thu, 03 Dec 2026 10:00:00 GMT" })).toMatchObject({ ok: true, notModified: true });
    const req = net.calls.find((c) => c.url === page)!;
    expect(req.headers["If-None-Match"]).toBe('"v1"');
    expect(req.headers["If-Modified-Since"]).toBe("Thu, 03 Dec 2026 10:00:00 GMT");
  });

  it("follows redirects to the final store URL", async () => {
    const final = "https://www.notebook.hu/final";
    const net = fakeNet({ ...robotsOk, [page]: status(301, { location: "/final" }), [final]: html(fixture("page-www.notebook.hu.html")) });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    expect(await fetchProductPage(page)).toMatchObject({ ok: true, finalUrl: final });
  });

  it("never fetches price-comparison sites, even via a redirect", async () => {
    const net = fakeNet({ ...robotsOk, [page]: status(302, { location: "https://www.arukereso.hu/x" }) });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    expect(await fetchProductPage(page)).toMatchObject({ ok: false, reason: "blocked" });
    expect(await fetchProductPage("https://argep.hu/p/1")).toMatchObject({ ok: false, reason: "blocked" });
    expect(net.calls.some((c) => /arukereso|argep/.test(c.url))).toBe(false);
  });

  it("resolves Google search-source redirects without reading them; the store's robots.txt still applies", async () => {
    const redirect = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQabc";
    const net = fakeNet({
      "https://vertexaisearch.cloud.google.com/robots.txt": html("User-agent: *\nDisallow: /"),
      [redirect]: status(302, { location: page }),
      ...robotsOk,
      [page]: html(fixture("page-www.notebook.hu.html")),
    });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    expect(await fetchProductPage(redirect)).toMatchObject({ ok: true, finalUrl: page });
    expect(net.calls.some((c) => c.url === "https://vertexaisearch.cloud.google.com/robots.txt")).toBe(false);
    const blockedStore = fakeNet({ [redirect]: status(302, { location: page }), "https://www.notebook.hu/robots.txt": html("User-agent: *\nDisallow: /") });
    setFetchDeps({ fetch: blockedStore.fetch, gapMs: 0 });
    expect(await fetchProductPage(redirect)).toMatchObject({ ok: false, reason: "blocked", detail: "disallowed by robots.txt" });
  });

  it("respects robots.txt", async () => {
    const net = fakeNet({ "https://www.notebook.hu/robots.txt": html("User-agent: *\nDisallow: /garmin"), [page]: html("never") });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    expect(await fetchProductPage(page)).toMatchObject({ ok: false, reason: "blocked", detail: "disallowed by robots.txt" });
    expect(net.calls.some((c) => c.url === page)).toBe(false);
  });

  it("403 and anti-bot challenge pages are `blocked`, never bypassed", async () => {
    const garmin = "https://garmin.hu/termek/venu-3/";
    const net = fakeNet({ "https://garmin.hu/robots.txt": status(404), [garmin]: html(fixture("page-garmin.hu.html")), [page]: status(403), ...robotsOk });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    expect(await fetchProductPage(garmin)).toMatchObject({ ok: false, reason: "blocked", detail: "anti-bot challenge page" });
    expect(await fetchProductPage(page)).toMatchObject({ ok: false, reason: "blocked" });
  });

  it("typed failures: not_found, no_product_data, currency_not_huf, timeout", async () => {
    const eur = fixture("page-www.notebook.hu.html").replace(/"priceCurrency"\s*:\s*"HUF"/g, '"priceCurrency":"EUR"');
    const net = fakeNet({
      ...robotsOk,
      "https://www.notebook.hu/gone": status(404),
      "https://www.notebook.hu/blog": html("<html><head><title>Blog</title></head><body><h1>News</h1></body></html>"),
      "https://www.notebook.hu/eur": html(eur),
      "https://www.notebook.hu/slow": () => {
        throw Object.assign(new Error("The operation timed out."), { name: "TimeoutError" });
      },
    });
    setFetchDeps({ fetch: net.fetch, gapMs: 0 });
    expect(await fetchProductPage("https://www.notebook.hu/gone")).toMatchObject({ ok: false, reason: "not_found" });
    expect(await fetchProductPage("https://www.notebook.hu/blog")).toMatchObject({ ok: false, reason: "no_product_data" });
    expect(await fetchProductPage("https://www.notebook.hu/eur")).toMatchObject({ ok: false, reason: "currency_not_huf" });
    expect(await fetchProductPage("https://www.notebook.hu/slow")).toMatchObject({ ok: false, reason: "timeout" });
  });

  it("waits between two requests to the same store", async () => {
    const net = fakeNet({ ...robotsOk, [page]: html(fixture("page-www.notebook.hu.html")) });
    let clock = 0;
    const waits: number[] = [];
    setFetchDeps({ fetch: net.fetch, gapMs: 3000, now: () => clock, sleep: async (ms) => { waits.push(ms); clock += ms; } });
    await fetchProductPage(page);
    await fetchProductPage(page);
    // robots, page, (robots cached) page: two waits of 3 s
    expect(waits).toEqual([3000, 3000]);
  });
});
