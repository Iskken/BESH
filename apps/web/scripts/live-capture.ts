/**
 * Acceptance helper (WP10): read a real store page with the server's polite fetcher and save it
 * through POST /api/captures, exactly like the extension would.
 * Usage: tsx scripts/live-capture.ts <product page url> [comment]
 */
import "./env";
import { fetchProductPage } from "../src/server/live/fetch";

const [url, comment] = process.argv.slice(2);
if (!url) throw new Error("usage: tsx scripts/live-capture.ts <url> [comment]");
const page = await fetchProductPage(url);
if (!page.ok || page.notModified) throw new Error(`could not read ${url}: ${page.ok ? "not modified" : `${page.reason} (${page.detail})`}`);
const p = page.product;
const body = {
  url: page.finalUrl,
  title: p.title,
  brand: p.brand ?? p.title.split(" ")[0],
  model: p.model,
  gtin: p.gtin,
  imageUrl: p.imageUrl,
  price: p.price,
  currency: p.currency,
  comment: comment ?? null,
  details: { ...p.details, sku: p.sku ?? p.details.sku },
  extraction: p.extraction,
  idempotencyKey: `live-capture-${Date.now()}`,
};
const res = await fetch(`${process.env.LURK_BASE_URL ?? "http://localhost:3000"}/api/captures`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
console.log(res.status, await res.text());
