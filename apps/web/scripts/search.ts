/**
 * Try the product search from the command line (WP11).
 * Usage: tsx scripts/search.ts '<SearchSpec JSON>'
 */
import "./env";
import { closeDb } from "../src/server/db";
import { searchProducts } from "../src/server/search/engine";

const spec = JSON.parse(process.argv[2] ?? "{}");
try {
  // Same time limit as /test: the web search finders take 1–2 minutes.
  const r = await searchProducts(spec, { deadlineMs: Date.now() + 280_000 });
  console.log(`queries: ${r.stats.searchQueries.join(" | ")}`);
  console.log(`candidates ${r.stats.candidates}, verified ${r.stats.verified}, dropped ${JSON.stringify(r.stats.dropped)}, ${(r.stats.ms / 1000).toFixed(1)} s`);
  for (const x of r.results) {
    console.log(`${x.tier.padEnd(10)} ${(x.price == null ? "unconfirmed" : `${x.price} Ft`).padEnd(12)} ${x.store.padEnd(24)} ${x.title.slice(0, 60)}`);
    console.log(`           ${x.reasons.join(" · ").slice(0, 150)}${x.unknowns.length ? ` | ? ${x.unknowns.join("; ").slice(0, 100)}` : ""}`);
  }
} catch (e) {
  console.error("ERROR:", (e as Error).message);
} finally {
  await closeDb();
}
