import { fetchProductPage, USER_AGENT } from "../src/server/live/fetch";
const urls = process.argv.slice(2);
for (const u of urls) {
  const r = await fetchProductPage(u);
  console.log(r.ok && !r.notModified ? `OK ${r.product.price} ${r.product.title.slice(0, 50)}` : `FAIL ${r.ok ? "304" : r.reason + " " + r.detail}`, "|", u.slice(0, 90));
}
// Raw look at what eMAG serves us
const res = await fetch(urls[0], { headers: { "User-Agent": USER_AGENT } });
const html = await res.text();
console.log("raw:", res.status, html.length, "bytes; ld+json:", (html.match(/application\/ld\+json/g) ?? []).length, "; title:", html.match(/<title[^>]*>([^<]*)/)?.[1]?.slice(0, 80));
