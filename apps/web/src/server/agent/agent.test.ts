import { describe, expect, it } from "vitest";
import { priceStats, totalOf } from "./prices";
import { mergePreference } from "./memory";
import { checkTemplate, renderTemplate } from "./render";
import { fallbackPriorities } from "../llm/prompts/agent-prioritize";
import type { OfferFact } from "./context";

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
    expect(r.items.map((i) => i.bucket)).toEqual(["unsorted", "someday", "urgent"]);
  });
});
