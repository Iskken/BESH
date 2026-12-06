import { describe, expect, it } from "vitest";
import { priceStats, totalOf } from "./prices";
import { mergePreference } from "./memory";
import { checkTemplate, renderTemplate } from "./render";
import { fallbackPriorities } from "../llm/prompts/agent-prioritize";
import { chatPrompt } from "../llm/prompts/agent-chat";
import { chatInput, MAX_HISTORY_MSG_CHARS, MAX_OFFERS_PER_ITEM_IN_CHAT } from "./chat";
import { CHAT_HISTORY_LIMIT, type AgentContext, type OfferFact } from "./context";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const day = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

describe("price stats", () => {
  it("flags a new 60-day low only when strictly below every earlier price", () => {
    const obs = [70, 50, 30, 0].map((d, i) => ({ price: [12000, 11000, 11500, 10000][i], shipping: 0, observedAt: day(d), seq: i }));
    const s = priceStats(obs, NOW)!;
    expect(s.isNew60Low).toBe(true); // the 70-day-old point is outside the window
    expect(s.low60).toBe(10000);
    expect(s.high60).toBe(11500);
    const tie = priceStats([...obs.slice(0, 3), { price: 11000, shipping: 0, observedAt: day(0), seq: 9 }], NOW)!;
    expect(tie.isNew60Low).toBe(false);
    expect(tie.lastAtOrBelowDaysAgo).toBe(50);
  });
  it("has no stats without observations, and unknown shipping means unknown total", () => {
    expect(priceStats([], NOW)).toBeNull();
    expect(totalOf(1000, null)).toBeNull();
    expect(totalOf(1000, 0)).toBe(1000);
  });
});

describe("preference merging", () => {
  const u = (direction: "likes" | "avoids", strength: number) => ({ key: "brand", value: "xiaomi", direction, strength, source: "test", note: "n" });
  it("reinforces the same direction and caps at 1", () => {
    const a = mergePreference(null, u("likes", 0.5), "t1");
    const b = mergePreference(a, u("likes", 0.5), "t2");
    expect(b.strength).toBe(0.65);
    expect(mergePreference({ ...b, strength: 0.95 }, u("likes", 0.9), "t3").strength).toBe(1);
    expect(b.evidence).toHaveLength(2);
  });
  it("weakens, then flips, on opposite evidence", () => {
    const a = mergePreference(null, u("likes", 0.6), "t1");
    expect(mergePreference(a, u("avoids", 0.2), "t2")).toMatchObject({ direction: "likes", strength: 0.4 });
    expect(mergePreference(a, u("avoids", 0.9), "t2")).toMatchObject({ direction: "avoids", strength: 0.3 });
  });
});

describe("reply templates", () => {
  const offer = (id: string, kind: OfferFact["kind"], price: number | null, shipping: number | null): OfferFact => ({
    id, kind, title: id, retailer: "eMAG", condition: "new", url: `https://x.test/${id}`, note: null, inStock: true,
    price, shipping, total: totalOf(price, shipping), stats: null, history: [], simulated: true,
  });
  const saved = offer("off_a", "saved", 32990, 0);
  const same = offer("off_b", "same_product", 28490, 1290);
  const sub = offer("off_c", "substitute", 21990, null);
  const idx = new Map([saved, same, sub].map((o) => [o.id, { offer: o, saved }]));
  it("rejects model-written prices, URLs and unknown ids", () => {
    const ids = new Set(idx.keys());
    expect(checkTemplate("It's 28 490 Ft now", ids)).toMatch(/price/);
    expect(checkTemplate("see https://emag.hu", ids)).toMatch(/URL/);
    expect(checkTemplate("{{total:off_zzz}}", ids)).toMatch(/unknown/);
    expect(checkTemplate("Now {{total:off_b}} at {{shop:off_b}}", ids)).toBeNull();
  });
  it("fills money from data and never counts a substitute or unknown total as a saving", () => {
    const out = renderTemplate("{{total:off_b}} saves {{saving:off_b}}; {{total:off_c}}; {{saving:off_c}}", idx);
    expect(out).toMatch(/^29[\s\u202f\u00a0.]?780 Ft incl\. shipping/);
    expect(out).toMatch(/saves 3[\s\u202f\u00a0.]?210/);
    expect(out).toContain("unknown shipping");
    expect(out).toContain("not comparable");
  });
});

describe("priority fallback", () => {
  it("puts items without a comment in unsorted and reads 'not urgent' as someday", () => {
    const r = fallbackPriorities({
      today: "2026-12-05", memory: [], preferences: [],
      items: [
        { missionId: "a", title: "x", comment: null, savedAt: day(1) },
        { missionId: "b", title: "x", comment: "Starting to run in spring. Not urgent at all.", savedAt: day(1) },
        { missionId: "c", title: "x", comment: "My old earbuds died", savedAt: day(1) },
      ],
    });
    expect(r.items.map((i) => i.bucket)).toEqual(["unsorted", "later", "priority"]);
  });
});

describe("chatInput and chatPrompt", () => {
  const mkOffer = (id: string, kind: OfferFact["kind"], price: number | null, opts: Partial<OfferFact> = {}): OfferFact => ({
    id,
    kind,
    title: `Offer ${id}`,
    retailer: "Shop",
    condition: "new",
    url: `https://shop.test/${id}`,
    note: null,
    inStock: true,
    price,
    shipping: 0,
    total: price,
    stats: null,
    history: [],
    simulated: false,
    ...opts,
  });

  it("slices history to 10, clips long messages, caps offers to 6 keeping saved & cheapestSame, and includes profile + memory", () => {
    const longMsg = "word ".repeat(140).trim(); // > 500 chars
    const history = Array.from({ length: 15 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "agent") as "user" | "agent",
      text: idx === 14 ? longMsg : `msg-${idx}`,
      createdAt: day(15 - idx),
    }));

    const offers: OfferFact[] = [
      mkOffer("off_saved", "saved", 50000),
      mkOffer("off_sub1", "substitute", 20000),
      mkOffer("off_sub2", "substitute", 21000),
      mkOffer("off_sub3", "substitute", 22000),
      mkOffer("off_sub4", "substitute", 23000),
      mkOffer("off_sub5", "substitute", 24000),
      mkOffer("off_sub6", "substitute", 25000),
      mkOffer("off_cheapest", "same_product", 40000),
      mkOffer("off_low60", "same_product", 45000, {
        stats: { current: 45000, low30: 45000, low60: 45000, high60: 55000, isNew60Low: true, isNew30Low: true, lastAtOrBelowDaysAgo: null, points: 3 },
      }),
    ];

    const ctx: AgentContext = {
      userId: "usr_1",
      userName: "Anna",
      language: "English",
      profile: {
        name: "Anna",
        persona: "Bargain hunter",
        about: "Lives in Budapest, size 38 shoes",
        country: "HU",
        currency: "HUF",
        monthlyBudget: 80000,
        statedPreferences: ["prefers free shipping"],
        favoriteRetailers: ["eMAG"],
        savingGoals: [{ name: "New bike", cost: 200000, currency: "HUF" }],
      },
      agentProfile: null,
      now: "2026-12-05T12:34:56.789Z",
      items: [
        {
          missionId: "mis_1",
          title: "Running Shoes",
          brand: "Nike",
          category: "shoes",
          comment: "For spring marathon",
          savedAt: "2026-12-01T10:00:00Z",
          offers,
          priority: { bucket: "deals", reason: "No rush", deadline: null, setBy: "agent" },
        },
      ],
      memory: [
        { id: "mem_1", kind: "fact", content: "Shoe size 38", remindAt: null, missionId: null, createdAt: day(5) },
      ],
      preferences: [],
      history,
    };

    const input = chatInput(ctx, "How are my shoes?");
    expect(input.now).toBe("2026-12-05T12:34Z");
    expect(input.history).toHaveLength(CHAT_HISTORY_LIMIT);
    expect(input.history[0].text).toBe("msg-5");
    expect(input.history[9].text.length).toBeLessThanOrEqual(MAX_HISTORY_MSG_CHARS);
    expect(input.history[9].text.endsWith("…")).toBe(true);

    const item = input.items[0] as { offers: { id: string }[] };
    expect(item.offers).toHaveLength(MAX_OFFERS_PER_ITEM_IN_CHAT);
    const offerIds = item.offers.map((o) => o.id);
    expect(offerIds).toContain("off_saved");
    expect(offerIds).toContain("off_cheapest");
    expect(offerIds).toContain("off_low60");

    expect(input.user).toMatchObject({
      name: "Anna",
      about: "Lives in Budapest, size 38 shoes",
      monthlyBudget: 80000,
      savingGoals: [{ name: "New bike", cost: 200000, currency: "HUF" }],
    });
    expect(input.memory).toEqual([{ id: "mem_1", kind: "fact", content: "Shoe size 38", remindAt: null }]);
  });

  it("chatPrompt.buildUser places User profile, Remembered about the user, and Wishlist before Recent conversation and Now:", () => {
    const text = chatPrompt.buildUser({
      now: "2026-12-05T12:34Z",
      language: "English",
      user: { name: "Anna" },
      message: "Hi",
      items: [{ missionId: "mis_1", title: "Shoes" }],
      memory: [{ id: "mem_1", kind: "fact", content: "Size 38", remindAt: null }],
      preferences: [],
      history: [{ role: "user", text: "Hello" }],
    });

    const idxProfile = text.indexOf("User profile:");
    const idxMemory = text.indexOf("Remembered about the user:");
    const idxWishlist = text.indexOf("Wishlist");
    const idxHistory = text.indexOf("Recent conversation");
    const idxNow = text.indexOf("Now:");

    expect(idxProfile).toBeGreaterThanOrEqual(0);
    expect(idxProfile).toBeLessThan(idxMemory);
    expect(idxMemory).toBeLessThan(idxWishlist);
    expect(idxWishlist).toBeLessThan(idxHistory);
    expect(idxHistory).toBeLessThan(idxNow);
  });
});
