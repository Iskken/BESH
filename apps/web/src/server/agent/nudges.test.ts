import { describe, expect, it } from "vitest";
import type { AgentContext, OfferFact, WishItem } from "./context";
import { budapest, daysUntil, findNudges, pickNudge, type SentRecord } from "./nudges";

// 10:00 Budapest on 6 Dec 2026 (UTC+1).
const NOW = Date.parse("2026-12-06T09:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

const offer = (o: Partial<OfferFact> & Pick<OfferFact, "id" | "kind">): OfferFact => ({
  title: "Thing", retailer: "shop.hu", condition: "new", url: "https://shop.hu/x", note: null, inStock: true,
  price: null, shipping: null, total: null, stats: null, history: [], simulated: false, ...o,
});
const item = (o: Partial<WishItem> & Pick<WishItem, "missionId">): WishItem => ({
  title: `Item ${o.missionId}`, brand: null, category: null, comment: null, savedAt: ago(1), offers: [], priority: null, ...o,
});
const ctx = (items: WishItem[]): AgentContext => ({ userId: "u", userName: "U", language: "English", profile: { name: null, persona: null, about: null, country: null, currency: null, monthlyBudget: null, statedPreferences: [], favoriteRetailers: [], savingGoals: [] }, agentProfile: null, now: new Date(NOW).toISOString(), items, memory: [], preferences: [], history: [] });
const prio = (deadline: string | null, bucket: "priority" | "deals" | "later" | "upcoming" = "upcoming") => ({ bucket, reason: "r", deadline, setBy: "user" as const });

describe("time helpers", () => {
  it("uses the Budapest calendar", () => {
    expect(budapest(NOW)).toEqual({ date: "2026-12-06", hour: 10 });
    expect(budapest(Date.parse("2026-12-06T23:30:00Z")).date).toBe("2026-12-07");
    expect(daysUntil("2026-12-09", NOW)).toBe(3);
    expect(daysUntil("2026-12-05", NOW)).toBe(-1);
  });
});

describe("findNudges", () => {
  it("deadline fires within 3 days only, with the best price from data", () => {
    const saved = offer({ id: "s", kind: "saved", price: 10000, shipping: 0, total: 10000 });
    const soon = item({ missionId: "a", priority: prio("2026-12-08"), offers: [saved] });
    const far = item({ missionId: "b", priority: prio("2026-12-20"), offers: [saved] });
    const past = item({ missionId: "c", priority: prio("2026-12-01"), offers: [saved] });
    const n = findNudges(ctx([soon, far, past]), NOW).filter((x) => x.kind === "deadline");
    expect(n.map((x) => x.missionId)).toEqual(["a"]);
    expect(n[0].title).toContain("in 2 days");
    expect(n[0].body).toMatch(/10[\s .,]?000/);
    // Demo relaxes the window but never fires for a past date.
    expect(findNudges(ctx([far, past]), NOW, { demo: true }).filter((x) => x.kind === "deadline").map((x) => x.missionId)).toEqual(["b"]);
  });

  it("cheaper: at least 5%, totals when known, else item price with a note", () => {
    const saved = offer({ id: "s", kind: "saved", total: 10000, price: 10000, shipping: 0 });
    const bit = offer({ id: "o1", kind: "same_product", retailer: "other.hu", total: 9800, price: 9800, shipping: 0 });
    const lot = offer({ id: "o2", kind: "same_product", retailer: "other.hu", total: 9000, price: 9000, shipping: 0 });
    const unknownSaved = offer({ id: "s2", kind: "saved", total: null, price: 10000, shipping: null });
    const sub = offer({ id: "x", kind: "substitute", total: 1000, price: 1000, shipping: 0 });
    const k = (items: WishItem[]) => findNudges(ctx(items), NOW).filter((x) => x.kind === "cheaper");
    expect(k([item({ missionId: "a", offers: [saved, bit] })])).toHaveLength(0);
    const hit = k([item({ missionId: "a", offers: [saved, lot] })]);
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ offerId: "o2", price: 9000 });
    expect(hit[0].body).toContain("10% less");
    // Unknown shipping is never 0: compare item prices only, and say so.
    const byPrice = k([item({ missionId: "a", offers: [unknownSaved, lot] })]);
    expect(byPrice).toHaveLength(1);
    expect(byPrice[0].body).toContain("shipping not included");
    // A different product (substitute) is never "the same product cheaper".
    expect(k([item({ missionId: "a", offers: [saved, sub] })])).toHaveLength(0);
  });

  it("stock only for Priority/Upcoming items, and only when the same product is in stock elsewhere", () => {
    const saved = offer({ id: "s", kind: "saved", inStock: false, total: 10000, price: 10000, shipping: 0 });
    const alt = offer({ id: "o", kind: "same_product", retailer: "other.hu", total: 11000, price: 11000, shipping: 0 });
    const k = (i: WishItem) => findNudges(ctx([i]), NOW).filter((x) => x.kind === "stock");
    expect(k(item({ missionId: "a", priority: prio(null, "priority"), offers: [saved, alt] }))).toHaveLength(1);
    expect(k(item({ missionId: "a", priority: prio(null, "later"), offers: [saved, alt] }))).toHaveLength(0);
    expect(k(item({ missionId: "a", priority: prio(null, "priority"), offers: [saved] }))).toHaveLength(0);
  });

  it("alternatives only for recent items; stale after 14 days, not for Priority or dated items", () => {
    const sub = offer({ id: "x", kind: "substitute", title: "Other model", total: 5000, price: 5000, shipping: 0 });
    const k = (i: WishItem, kind: string) => findNudges(ctx([i]), NOW).filter((x) => x.kind === kind);
    expect(k(item({ missionId: "a", savedAt: ago(2), offers: [sub] }), "alternatives")).toHaveLength(1);
    expect(k(item({ missionId: "a", savedAt: ago(10), offers: [sub] }), "alternatives")).toHaveLength(0);
    expect(k(item({ missionId: "a", savedAt: ago(15) }), "stale")).toHaveLength(1);
    expect(k(item({ missionId: "a", savedAt: ago(5) }), "stale")).toHaveLength(0);
    expect(k(item({ missionId: "a", savedAt: ago(15), priority: prio(null, "priority") }), "stale")).toHaveLength(0);
    expect(k(item({ missionId: "a", savedAt: ago(15), priority: prio("2027-01-10", "later") }), "stale")).toHaveLength(0);
  });

  it("alternatives are judged against the saved listing: only cheaper ones are news when its price is known", () => {
    const saved = offer({ id: "s", kind: "saved", total: 10000, price: 10000, shipping: 0, retailer: "alza.hu" });
    const pricier = offer({ id: "x", kind: "substitute", title: "Pricier", total: 12000, price: 12000, shipping: 0 });
    const cheaper = offer({ id: "y", kind: "substitute", title: "Cheaper", total: 8000, price: 8000, shipping: 0 });
    const k = (offers: OfferFact[]) => findNudges(ctx([item({ missionId: "a", offers })]), NOW).filter((x) => x.kind === "alternatives");
    expect(k([saved, pricier])).toHaveLength(0);
    const hit = k([saved, pricier, cheaper]);
    expect(hit[0]!.title).toContain("Cheaper option");
    expect(hit[0]!.body).toMatch(/Cheaper at shop\.hu: 8\s000\sFt \(2\s000\sFt less than at alza\.hu, where you saved it\)/);
  });

  it("orders by importance: deadline before cheaper before stale", () => {
    const saved = offer({ id: "s", kind: "saved", total: 10000, price: 10000, shipping: 0 });
    const lot = offer({ id: "o", kind: "same_product", total: 8000, price: 8000, shipping: 0 });
    const n = findNudges(ctx([item({ missionId: "old", savedAt: ago(30) }), item({ missionId: "c", offers: [saved, lot] }), item({ missionId: "d", priority: prio("2026-12-07"), offers: [saved] })]), NOW);
    expect(n.map((x) => x.kind)).toEqual(["deadline", "cheaper", "stale"]);
  });
});

describe("readable messages and no dearer alternatives", () => {
  it("shortens shouting store titles", async () => {
    const { shortName } = await import("./nudges");
    expect(shortName("HP HYPERX CLOUD II CORE WIRELESS GAMING HEADSET/FEJHALLGATÓ")).toBe("HP Hyperx Cloud II");
    expect(shortName("ASUS ROG PELTA")).toBe("ASUS ROG Pelta");
    expect(shortName("Razer Kraken V3 X gaming headset - fekete (RZ04-03750100-R3M1)")).toBe("Razer Kraken V3 X");
  });
  it("only suggests alternatives that cost less than the saved item", async () => {
    const saved = offer({ id: "s", kind: "saved", price: 37390 });
    const dear = offer({ id: "d", kind: "substitute", title: "HP HYPERX CLOUD II CORE", price: 55605 });
    const cheap = offer({ id: "c", kind: "substitute", title: "Razer Kraken V3 X", retailer: "patronestoner.hu", price: 14879 });
    const only = (offers: OfferFact[]) => findNudges(ctx([item({ missionId: "a", offers })]), NOW).filter((x) => x.kind === "alternatives");
    expect(only([saved, dear])).toHaveLength(0);
    const n = only([saved, dear, cheap]);
    expect(n[0].body).toContain("Razer Kraken V3 X");
    expect(n[0].body).not.toContain("HYPERX");
    const { withoutPricierAlternatives } = await import("./context");
    expect(withoutPricierAlternatives([saved, dear, cheap]).map((o) => o.id)).toEqual(["s", "c"]);
  });
});

describe("pickNudge policy", () => {
  const saved = offer({ id: "s", kind: "saved", total: 10000, price: 10000, shipping: 0 });
  const nudges = findNudges(ctx([item({ missionId: "a", priority: prio("2026-12-07"), offers: [saved] }), item({ missionId: "b", savedAt: ago(20) })]), NOW);
  const rec = (missionId: string | null, hoursAgo: number, dedupeKey = `${missionId}:price_low_60:o:1`): SentRecord => ({ missionId, createdAt: new Date(NOW - hoursAgo * 3600_000).toISOString(), dedupeKey });

  it("sends the most important one", () => {
    expect(pickNudge(nudges, [], NOW).nudge?.missionId).toBe("a");
  });
  it("stays quiet between 22:00 and 08:00 Budapest", () => {
    expect(pickNudge(nudges, [], Date.parse("2026-12-06T21:30:00Z")).why).toBe("quiet hours");
    expect(pickNudge(nudges, [], Date.parse("2026-12-06T06:30:00Z")).why).toBe("quiet hours");
  });
  it("stops at 2 proactive messages per Budapest day; reminders don't count", () => {
    expect(pickNudge(nudges, [rec("x", 1), rec("y", 2)], NOW).why).toBe("daily limit reached");
    expect(pickNudge(nudges, [rec("x", 1), { missionId: null, createdAt: ago(0), dedupeKey: "memory:m1" }], NOW).nudge).not.toBeNull();
  });
  it("never repeats a situation and pauses an item for 3 days", () => {
    const told = rec("a", 100, `${nudges[0].missionId}:${nudges[0].type}:-:-`);
    expect(pickNudge(nudges, [told], NOW).nudge?.missionId).toBe("b");
    expect(pickNudge(nudges, [rec("a", 10)], NOW).nudge?.missionId).toBe("b");
    expect(pickNudge(nudges, [rec("a", 80)], NOW).nudge?.missionId).toBe("a");
  });
});
