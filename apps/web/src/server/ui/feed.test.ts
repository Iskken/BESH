import { beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests, schema } from "../db";
import { DEFAULT_USER_ID } from "../db/schema";
import { seedDatabase } from "../seed";
import { fakeAdapter, setLlm } from "../llm";
import { addUiItem, applyUiAction, uiState } from "./feed";

const U = DEFAULT_USER_ID;

beforeEach(async () => {
  await resetDbForTests();
  await seedDatabase();
  setLlm(fakeAdapter());
});

async function withOffers(missionId: string) {
  const db = await getDb();
  const [m] = await db.select().from(schema.missions).where((await import("drizzle-orm")).eq(schema.missions.id, missionId));
  const [c] = await db.select().from(schema.captures).where((await import("drizzle-orm")).eq(schema.captures.id, m.captureId));
  const offer = (id: string, url: string, title: string, price: number, shipping: number | null) => ({
    o: { id, title, brand: "X", model: "Y", gtin: null, category: "headphones", capabilities: [], specs: {}, retailer: id === "o_saved" ? "MediaMarkt" : "eMAG", url, condition: "new", source: "simulated" as const, imageUrl: null, notes: "MOCK. note" },
    obs: { id: `obs_${id}`, offerId: id, price, shipping, inStock: true, observedAt: new Date().toISOString(), source: "simulated" as const, seq: 1 },
  });
  const rows = [offer("o_saved", c.url, c.title, 32990, 0), offer("o_same", "https://emag.test/x", c.title, 28490, 1290), offer("o_sub", "https://alza.test/z", "Other buds", 21990, null)];
  for (const r of rows) {
    await db.insert(schema.offers).values(r.o);
    await db.insert(schema.priceObservations).values(r.obs);
  }
  await db.insert(schema.recommendations).values({
    id: "rec_t", missionId, missionRevision: 1, type: "wait", primaryOfferId: null, exactOfferIds: ["o_saved", "o_same"], alternativeOfferIds: ["o_sub"],
    headline: "", rationale: "", assumptions: [], ranking: {}, fallbackUsed: [], coolOffUntil: null, createdAt: new Date().toISOString(),
  });
}

describe("gallery UI feed", () => {
  it("persists region and budget currency across subsequent profile edits", async () => {
    await applyUiAction(U, { action: "profile", patch: { country: "Germany", currency: "EUR", monthlyBudget: 500 } });
    expect((await uiState(U)).profile).toMatchObject({ country: "Germany", currency: "EUR", monthlyBudget: 500 });
    await applyUiAction(U, { action: "profile", patch: { retailers: ["IKEA"] } });
    expect((await uiState(U)).profile).toMatchObject({ country: "Germany", currency: "EUR", monthlyBudget: 500, retailers: ["IKEA"] });
  });

  it("maps a wishlist item with offers, a substitute and a saving, in forints", async () => {
    const id = await addUiItem(U, { name: "Soundcore Liberty 4 NC", url: "https://mediamarkt.test/buds", price: 32990, note: "tram rides" });
    await withOffers(id);
    const { items } = await uiState(U);
    const it0 = items.find((i) => i.id === id)!;
    expect(it0.savedPrice).toBe(32990);
    expect(it0.price).toBe(29780); // cheapest identical offer incl. shipping
    expect(it0.status).toBe("deal");
    expect(it0.offers.map((o) => o.retailer)).toEqual(["eMAG", "MediaMarkt"]);
    expect(it0.offers[1].delivery).toBe("Free delivery");
    expect(it0.alternatives[0]).toMatchObject({ name: "Other buds", price: 21990, why: "note" });
    expect(it0.recommendation.reasoning).toMatch(/cheaper at eMAG/);
  });
  it("persists the user's own edits: priority, later, note, order, remove/restore", async () => {
    const a = await addUiItem(U, { name: "A", note: "need it" });
    const b = await addUiItem(U, { name: "B" });
    await applyUiAction(U, { action: "priority", id: a, on: true });
    await applyUiAction(U, { action: "later", id: b, on: true });
    await applyUiAction(U, { action: "note", id: b, note: "maybe" });
    await applyUiAction(U, { action: "order", ids: [b, a] });
    let s = await uiState(U);
    expect(s.items.map((i) => i.id)).toEqual([b, a]);
    expect(s.items.find((i) => i.id === a)).toMatchObject({ priority: true, bucket: "priority" });
    await applyUiAction(U, { action: "bucket", id: a, bucket: "upcoming" });
    expect((await uiState(U)).items.find((i) => i.id === a)).toMatchObject({ priority: false, bucket: "upcoming" });
    await applyUiAction(U, { action: "priority", id: a, on: true });
    expect(s.items.find((i) => i.id === b)).toMatchObject({ status: "later", note: "maybe" });
    await applyUiAction(U, { action: "remove", id: a });
    expect((await uiState(U)).items.map((i) => i.id)).toEqual([b]);
    await applyUiAction(U, { action: "restore", id: a });
    s = await uiState(U);
    expect(s.items).toHaveLength(2);
  });
  it("unknown prices stay 0 (= unknown in the UI), never a made-up number", async () => {
    const id = await addUiItem(U, { name: "Shoes" });
    const it0 = (await uiState(U)).items.find((i) => i.id === id)!;
    expect(it0.price).toBe(0);
    expect(it0.offers).toEqual([]);
  });
  it("the Telegram link can't be changed from the profile (it's the sign-in identity)", async () => {
    // Before sign-in existed, typing someone's @username here linked their Telegram to this account.
    await applyUiAction(U, { action: "profile", patch: { telegramUsername: "Dizbalanser", telegramChatId: "999" } });
    const s = await uiState(U);
    expect(s.profile.telegramUsername).toBeNull();
    expect(s.profile.telegramChatId).toBeNull();
    const db = await getDb();
    const rows = await db.select().from(schema.settings).where((await import("drizzle-orm")).eq(schema.settings.key, "ui_tg_username_map"));
    expect(rows).toHaveLength(0);
  });
});

describe("searchStatus (the item page's loading state)", () => {
  const at = Date.parse("2026-12-05T20:00:00Z");
  it("searching while the pipeline researches; ready/failed after; a stuck search stops spinning after 8 minutes", async () => {
    const { searchStatus } = await import("./feed");
    expect(searchStatus({ researchStatus: "researching", updatedAt: "2026-12-05T19:58:00Z", intent: null }, null, at)).toEqual({ state: "searching", startedAt: "2026-12-05T19:58:00Z", understood: false, outcome: null });
    expect(searchStatus({ researchStatus: "researching", updatedAt: "2026-12-05T19:58:00Z", intent: {} }, null, at).understood).toBe(true);
    expect(searchStatus({ researchStatus: "researching", updatedAt: "2026-12-05T19:50:00Z", intent: null }, null, at).state).toBe("failed");
    expect(searchStatus({ researchStatus: "ready", updatedAt: "2026-12-05T19:50:00Z", intent: {} }, null, at)).toEqual({ state: "ready", startedAt: null, understood: true, outcome: null });
    expect(searchStatus(undefined, null, at).state).toBe("idle");
  });
});
