import "./env";
import pg from "pg";
import { fetchProductPage } from "../src/server/live/fetch";
import { stripTracking } from "../src/server/live/serpapi";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const rows = (await c.query("select response from serp_cache where engine='google_immersive_product'")).rows;
await c.end();
const links = new Set<string>();
for (const r of rows) for (const s of r.response.product_results?.stores ?? []) if (/emag\.hu/.test(s.link ?? "")) links.add(stripTracking(s.link));
console.log(links.size, "eMAG links");
for (const u of [...links].slice(0, 6)) {
  const r = await fetchProductPage(u);
  console.log(r.ok && !r.notModified ? `OK ${r.product.price} via ${r.product.extraction.price}` : `FAIL ${r.ok ? "304" : r.reason + " " + r.detail}`, "|", u.slice(0, 100));
}
