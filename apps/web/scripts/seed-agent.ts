// Load the mock personas from data/mock/wishlists.json into the AGENT database as separate users,
// with 60 days of simulated price history per offer. Replaces only the personas' own data; other
// users (your own list) are untouched, and Telegram links survive a re-seed.
//
//   pnpm seed:agent            # all four users (Anna, Bence, Dóra, Gergő)
//   pnpm seed:agent gergo      # only Gergő
//
// Refuses to run unless DATABASE_URL points at a database whose name contains "agent",
// so it can never wipe the shared team database.
import "./env";
import fs from "node:fs";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { closeDb, getDb, schema } from "../src/server/db";
import { nowIso } from "../src/server/ids";

type Product = {
  title: string; brand: string; model: string; category: string; retailer: string;
  price: number | null; shipping: number | null; inStock: boolean; condition: string; url: string; currency: string;
};
type Item = { id: string; savedAt: string; comment: string; product: Product; alternatives: { id: string; kind: "same_product" | "substitute"; note: string; product: Product }[] };
type Data = { users: { id: string; name: string; persona: string; about: string; wishlist: Item[] }[] };

const HISTORY_DAYS = 60;

const dbName = (() => {
  try { return new URL(process.env.DATABASE_URL ?? "").pathname.replace(/^\//, ""); } catch { return ""; }
})();
if (!dbName.includes("agent")) {
  console.error(`Refusing to seed: DATABASE_URL points at "${dbName || "?"}", not an agent database.`);
  process.exit(1);
}

const file = path.resolve(import.meta.dirname, "../../../data/mock/wishlists.json");
const data: Data = JSON.parse(fs.readFileSync(file, "utf8"));
const want = process.argv[2]?.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const users = want ? data.users.filter((u) => u.id === `usr_${want}`) : data.users;
if (!users.length) {
  console.error(`Unknown persona "${process.argv[2]}". Pick one of: ${data.users.map((u) => u.id.slice(4)).join(", ")}`);
  process.exit(1);
}

// Deterministic PRNG per offer so history is the same on every seed.
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const round90 = (n: number) => Math.max(990, Math.round(n / 1000) * 1000 - 10); // 32 990-style prices

/**
 * Daily prices ending at `current`. Patterns (picked per offer):
 *  - new_low: drifted down; today is the lowest price in 60 days
 *  - was_cheaper: a sale ~3 weeks ago was ~12% below today
 *  - steady: small wobble around today's price
 *  - rising: was ~8% cheaper a month ago, crept up
 */
function history(current: number, seed: string): { daysAgo: number; price: number; pattern: string }[] {
  const r = rng(seed);
  const pattern = ["new_low", "was_cheaper", "steady", "rising"][Math.floor(r() * 4)];
  const out: { daysAgo: number; price: number; pattern: string }[] = [];
  for (let d = HISTORY_DAYS; d >= 0; d -= 3) {
    const t = 1 - d / HISTORY_DAYS; // 0 → 1
    const wobble = 1 + (r() - 0.5) * 0.04;
    let f = 1;
    if (pattern === "new_low") f = 1.15 - 0.15 * t;
    if (pattern === "was_cheaper") f = d >= 18 && d <= 24 ? 0.88 : 1.03;
    if (pattern === "rising") f = 0.92 + 0.08 * t;
    let price = d === 0 ? current : round90(current * f * wobble);
    if (pattern === "new_low" && d > 0) price = Math.max(price, current + 1000);
    out.push({ daysAgo: d, price, pattern });
  }
  return out;
}

const db = await getDb();
const now = Date.now();
const iso = (daysAgo: number) => new Date(now - daysAgo * 86400_000).toISOString();
let seq = 0;
const patterns: Record<string, number> = {};

await db.transaction(async (tx) => {
  // Only the mock personas' data is replaced; other users (e.g. your own list) are left alone.
  const ids = users.map((u) => u.id);
  const missionIds = (await tx.select({ id: schema.missions.id }).from(schema.missions).where(inArray(schema.missions.userId, ids))).map((m) => m.id);
  const captureIds = (await tx.select({ id: schema.captures.id }).from(schema.captures).where(inArray(schema.captures.userId, ids))).map((c) => c.id);
  for (const t of [schema.chatMessages, schema.userPreferences, schema.userMemory, schema.notifications, schema.feedback, schema.insights])
    await tx.delete(t).where(inArray(t.userId, ids));
  if (missionIds.length) {
    await tx.delete(schema.itemPriorities).where(inArray(schema.itemPriorities.missionId, missionIds));
    await tx.delete(schema.recommendations).where(inArray(schema.recommendations.missionId, missionIds));
    await tx.delete(schema.requirements).where(inArray(schema.requirements.missionId, missionIds));
    await tx.delete(schema.missions).where(inArray(schema.missions.id, missionIds));
  }
  if (captureIds.length) await tx.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
  // Mock offers are the ones this script created (off_wish_… / off_alt_…).
  const mockOffers = (await tx.select({ id: schema.offers.id }).from(schema.offers)).map((o) => o.id).filter((id) => /^off_(wish|alt)_/.test(id));
  if (mockOffers.length) {
    await tx.delete(schema.priceObservations).where(inArray(schema.priceObservations.offerId, mockOffers));
    await tx.delete(schema.offers).where(inArray(schema.offers.id, mockOffers));
  }

  async function addOffer(id: string, p: Product, note: string | null) {
    await tx.insert(schema.offers).values({
      id, title: p.title, brand: p.brand, model: p.model, gtin: null, category: p.category,
      capabilities: [], specs: { condition: p.condition }, retailer: p.retailer, url: p.url,
      condition: p.condition, source: "simulated", imageUrl: null, notes: note ? `MOCK. ${note}` : "MOCK",
    });
    if (p.price == null) return; // unknown price: no observations at all
    for (const h of history(p.price, id)) {
      patterns[h.pattern] = (patterns[h.pattern] ?? 0) + (h.daysAgo === 0 ? 1 : 0);
      await tx.insert(schema.priceObservations).values({
        id: `obs_${id}_${h.daysAgo}`, offerId: id, price: h.price, shipping: p.shipping,
        inStock: h.daysAgo === 0 ? p.inStock : true, observedAt: iso(h.daysAgo), source: "simulated", seq: seq++,
      });
    }
  }

  for (const user of users) {
  await tx.insert(schema.users)
    .values({ id: user.id, name: user.name, persona: user.persona, about: user.about, telegramChatId: null, createdAt: nowIso() })
    .onConflictDoUpdate({ target: schema.users.id, set: { name: user.name, persona: user.persona, about: user.about } });
  for (const item of user.wishlist) {
    const capId = `cap_${item.id}`;
    const misId = `mis_${item.id}`;
    const origOffer = `off_${item.id}`;
    await tx.insert(schema.captures).values({
      id: capId, userId: user.id, url: item.product.url, canonicalUrl: item.product.url, title: item.product.title,
      brand: item.product.brand, model: item.product.model, gtin: null, imageUrl: null,
      price: item.product.price, currency: "HUF", rawComment: item.comment, details: null,
      extraction: { source: "mock" }, idempotencyKey: `mock_${item.id}`, createdAt: item.savedAt,
    });
    await tx.insert(schema.missions).values({
      id: misId, userId: user.id, captureId: capId, state: "active", researchStatus: "ready", revision: 1, intent: null,
      intentRevision: null, priority: null, resolution: null, paidAmount: null, alternativesOptIn: false,
      createdAt: item.savedAt, updatedAt: item.savedAt,
    });
    // The saved listing itself is also an offer, so its price history is tracked.
    await addOffer(origOffer, item.product, "The listing the user saved.");
    const exact: string[] = [origOffer];
    const alts: string[] = [];
    for (const a of item.alternatives) {
      const id = `off_${a.id}`;
      await addOffer(id, a.product, a.note);
      (a.kind === "same_product" ? exact : alts).push(id);
    }
    await tx.insert(schema.recommendations).values({
      id: `rec_${item.id}`, missionId: misId, missionRevision: 1, type: "wait", primaryOfferId: null,
      exactOfferIds: exact, alternativeOfferIds: alts, headline: "Mock alternatives",
      rationale: "Alternatives loaded from the mock dataset.", assumptions: [],
      ranking: { mock: true }, fallbackUsed: [], coolOffUntil: null, createdAt: item.savedAt,
    });
  }
  }
});

for (const u of users) console.log(`Loaded ${u.name} (${u.persona}) as ${u.id}: ${u.wishlist.length} items, ${u.wishlist.reduce((s, i) => s + i.alternatives.length, 0)} alternatives.`);
console.log(`Database "${dbName}": ${seq} simulated price observations.`);
console.log(`Price patterns: ${Object.entries(patterns).map(([k, v]) => `${k} ${v}`).join(", ")}`);
await closeDb();
