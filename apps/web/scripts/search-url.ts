/**
 * Run the product search for any product link, like the background process would (WP11).
 * Usage: tsx scripts/search-url.ts <url> [scope] [rankBy]
 */
import "./env";
import { closeDb } from "../src/server/db";
import { fetchProductPage } from "../src/server/live/fetch";
import { hostOf } from "../src/server/live/store";
import { cleanTitle, nameFromUrl } from "../src/server/live/product-name";
import { searchProducts } from "../src/server/search/engine";
import type { SearchSpecInput } from "../src/server/search/spec";

const [url, scope = "exact", rankBy = "cheapest"] = process.argv.slice(2);
try {
  const page = await fetchProductPage(url);
  const p = page.ok && !page.notModified ? page.product : null;
  const name = p?.title ?? ((!page.ok ? (page.titles ?? []).map((t) => cleanTitle(t, hostOf(url))).find(Boolean) : null) || nameFromUrl(url));
  console.log(`Saved page: ${hostOf(url)} → ${p ? `read: ${p.price} ${p.currency}` : `no price (${page.ok ? "not modified" : page.reason})`}`);
  console.log(`Product name used: ${name}`);
  if (!name) throw new Error("no product name");
  const anchor = { title: name, brand: p?.brand ?? null, model: p?.model ?? null, gtin: p?.gtin ?? null, price: p?.currency === "HUF" ? p.price : null, url };
  const r = await searchProducts({ anchor, scope, rankBy, variant: { color: scope === "exact" ? "must" : "any" } } as SearchSpecInput);
  console.log(`\nGoogle queries: ${r.stats.searchQueries.join(" | ")}`);
  console.log(`Candidates ${r.stats.candidates} → returned ${r.results.length} (verified ${r.stats.verified}) in ${(r.stats.ms / 1000).toFixed(1)} s; dropped ${JSON.stringify(r.stats.dropped)}\n`);
  for (const x of r.results) {
    console.log(`${x.tier.padEnd(10)} ${(x.price == null ? "unconfirmed" : `${x.price.toLocaleString("hu-HU")} Ft`).padEnd(13)} ${x.store.slice(0, 22).padEnd(22)} ${x.title.slice(0, 70)}`);
    console.log(`           ${x.url.slice(0, 110)}`);
    console.log(`           ${[...x.reasons, ...x.unknowns.map((u) => `? ${u}`)].join(" · ").slice(0, 160)}`);
  }
} catch (e) {
  console.error("ERROR:", (e as Error).message);
} finally {
  await closeDb();
}
