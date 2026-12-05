import "./env";
import pg from "pg";
import fs from "node:fs";
import { fetchProductPage, USER_AGENT } from "../src/server/live/fetch";
import { mapImmersiveStores, productStores } from "../src/server/live/serpapi";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const rows = (await c.query("select response from serp_cache where engine='google_shopping'")).rows;
await c.end();
const cards = rows.flatMap((r) => r.response.shopping_results ?? []).filter((x: any) => x.source === "eMAG" && x.immersive_product_page_token).slice(0, 2);
for (const card of cards) {
  const stores = await productStores(card.immersive_product_page_token);
  const em = stores.find((s) => s.url.includes("emag.hu"));
  if (!em) { console.log("no emag link for", card.title); continue; }
  const r = await fetchProductPage(em.url);
  console.log(r.ok && !r.notModified ? `OK ${r.product.price}` : `FAIL ${r.ok ? "304" : r.reason + " " + r.detail}`, "|", em.url.slice(0, 110));
  if (!r.ok) {
    const html = await (await fetch(em.url, { headers: { "User-Agent": USER_AGENT } })).text();
    fs.writeFileSync(process.argv[2], html);
    console.log("saved failing page:", html.length, "bytes; ld+json blocks:", (html.match(/application\/ld\+json/g) ?? []).length, "; itemprop price:", /itemprop="price"/.test(html), "; title:", html.match(/<title[^>]*>([^<]*)/)?.[1]?.slice(0, 70));
    break;
  }
}
