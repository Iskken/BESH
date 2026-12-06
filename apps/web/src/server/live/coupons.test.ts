import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests } from "../db";
import { SerpBudgetExceeded, setSerpTransport } from "./serpapi";
import {
  extractCouponsFromText,
  extractProgramsFromResults,
  lookupCouponsBatch,
  normalizeStoreKey,
  verifyCoupon,
  type CouponItem,
} from "./coupons";

describe("normalizeStoreKey", () => {
  it("normalizes URLs and host-like store names", () => {
    expect(normalizeStoreKey("https://www.alza.hu/iphone-16", "Alza")).toBe("alza.hu");
    expect(normalizeStoreKey(null, "www.emag.hu")).toBe("emag.hu");
    expect(normalizeStoreKey(null, "MediaMarkt")).toBe("mediamarkt");
    expect(normalizeStoreKey(null, "   ")).toBe("");
  });
});

describe("extractCouponsFromText", () => {
  it("extracts verbatim code, discount, minSpend, and expiry while skipping false positives", () => {
    const text =
      "Kuponkód: ALZA10 - 10% kedvezmény min. 50 000 Ft felett, érvényes 2026-12-31-ig. Ignore HTTPS HTML 512GB HUF!";
    const coupons = extractCouponsFromText(text, "alza.hu", "https://www.alza.hu/kuponok");

    expect(coupons).toHaveLength(1);
    expect(coupons[0]).toMatchObject({
      code: "ALZA10",
      discountText: "10%",
      minSpend: 50000,
      currency: "HUF",
      expiresAt: "2026-12-31",
      source: "alza.hu",
      sourceUrl: "https://www.alza.hu/kuponok",
      active: true,
      disableReason: null,
    });
  });

  it("handles English promo text with DD.MM.YYYY expiry and EUR minSpend", () => {
    const text =
      "Use code SAVE20 for 20 EUR off on orders over 100 EUR (valid until 31.12.2026). Specs: 4000mAh 120Hz 50MP.";
    const coupons = extractCouponsFromText(text, "shop.eu", "https://shop.eu/promo");

    expect(coupons).toHaveLength(1);
    expect(coupons[0]).toMatchObject({
      code: "SAVE20",
      discountText: "20 EUR",
      minSpend: 100,
      currency: "EUR",
      expiresAt: "2026-12-31",
    });
  });

  it("rejects lowercase non-digit delimited words and standalone non-digit words", () => {
    const text = "Promo code: discount today ONLY FREE HTML HTTPS 512GB 1TB 5000MAH";
    expect(extractCouponsFromText(text, "alza.hu", "https://www.alza.hu")).toEqual([]);
  });
});

describe("extractProgramsFromResults", () => {
  it("accepts official store-domain programs and rejects third-party/social sites", () => {
    const programs = extractProgramsFromResults(
      [
        {
          title: "AlzaPlus+ hűségprogram",
          link: "https://www.alza.hu/alzaplus",
          snippet: "Ingyenes kiszállítás és exkluzív klub kedvezmények.",
        },
        {
          title: "Alza kuponok és cashback",
          link: "https://kuponkodok.hu/alza",
          snippet: "Alza kuponok egy helyen.",
        },
        {
          title: "Alza Facebook Club",
          link: "https://facebook.com/alza",
          snippet: "Alza club akciók.",
        },
        {
          title: "Alza Benefit diák kedvezmény",
          link: "https://benefit.alza.hu/diak",
          snippet: "Diák kedvezmények.",
        },
      ],
      "alza.hu",
    );

    expect(programs).toHaveLength(2);
    expect(programs.map((p) => p.url)).toEqual([
      "https://www.alza.hu/alzaplus",
      "https://benefit.alza.hu/diak",
    ]);
    expect(programs[0].kind).toBe("loyalty");
  });
});

describe("verifyCoupon", () => {
  const baseCoupon: CouponItem = {
    code: "ALZA10",
    discountText: "10%",
    description: "10% off",
    minSpend: 50000,
    currency: "HUF",
    expiresAt: "2026-12-31",
    source: "alza.hu",
    sourceUrl: "https://www.alza.hu/kupon",
    verified: false,
    active: true,
    disableReason: null,
  };

  it("disables expired coupons with disableReason expired", () => {
    const res = verifyCoupon(baseCoupon, 80000, "2027-01-01");
    expect(res.active).toBe(false);
    expect(res.disableReason).toBe("expired");
  });

  it("disables coupons whose minSpend is not met", () => {
    const res = verifyCoupon(baseCoupon, 30000, "2026-12-01");
    expect(res.active).toBe(false);
    expect(res.disableReason).toBe("min_spend_not_met");
  });

  it("keeps valid active coupons active", () => {
    const res = verifyCoupon(baseCoupon, 60000, "2026-12-01");
    expect(res.active).toBe(true);
    expect(res.disableReason).toBeNull();
  });
});

describe("lookupCouponsBatch", () => {
  const prevOpenAiKey = process.env.OPENAI_API_KEY;

  beforeEach(async () => {
    delete process.env.OPENAI_API_KEY;
    await resetDbForTests();
  });

  afterEach(() => {
    setSerpTransport(null);
    if (prevOpenAiKey !== undefined) process.env.OPENAI_API_KEY = prevOpenAiKey;
    else delete process.env.OPENAI_API_KEY;
  });

  it("deduplicates entries by store host so multiple items at alza.hu only trigger 1 store lookup", async () => {
    let calls = 0;
    setSerpTransport(async (params) => {
      calls += 1;
      if (params.q.includes("kuponkód")) {
        return {
          organic_results: [
            {
              title: "Alza kuponkód",
              link: "https://www.alza.hu/kuponok",
              snippet: "Kuponkód: ALZA15 - 15% kedvezmény min. 40 000 Ft felett, érvényes 2027-01-31-ig.",
            },
          ],
        };
      }
      return {
        organic_results: [
          {
            title: "AlzaPlus+ Klub",
            link: "https://www.alza.hu/alzaplus",
            snippet: "Hűségprogram ingyenes szállítással.",
          },
          {
            title: "Kupon aggregator",
            link: "https://kuponkodok.hu/alza",
            snippet: "Alza club akciók",
          },
        ],
      };
    });

    const byStore = await lookupCouponsBatch([
      { url: "https://www.alza.hu/item-1", store: "Alza", title: "Item 1", price: 60000 },
      { url: "https://alza.hu/item-2", store: "Alza.hu", title: "Item 2", price: 60000 },
    ]);

    expect(Object.keys(byStore)).toEqual(["alza.hu"]);
    // 1 store lookup = 2 planned queries (coupon + program)
    expect(calls).toBe(2);
    expect(byStore["alza.hu"].coupons).toHaveLength(1);
    expect(byStore["alza.hu"].activeCoupons).toHaveLength(1);
    expect(byStore["alza.hu"].coupons[0].code).toBe("ALZA15");
    expect(byStore["alza.hu"].programs.some((p) => p.url === "https://www.alza.hu/alzaplus" && p.kind === "loyalty")).toBe(true);
    expect(byStore["alza.hu"].programs.some((p) => p.url.includes("kuponkodok.hu"))).toBe(false);

    // Second call for the same store uses the 24h store-level cache (no extra SerpApi calls)
    // while re-evaluating minSpend against the new item's price.
    const cachedBelowMinSpend = await lookupCouponsBatch([
      { url: "https://www.alza.hu/cheaper-item", store: "Alza", title: "Cheaper", price: 15000 },
    ]);
    expect(calls).toBe(2);
    expect(cachedBelowMinSpend["alza.hu"].coupons[0].active).toBe(false);
    expect(cachedBelowMinSpend["alza.hu"].coupons[0].disableReason).toBe("min_spend_not_met");
    expect(cachedBelowMinSpend["alza.hu"].activeCoupons).toHaveLength(0);
    expect(cachedBelowMinSpend["alza.hu"].programs).toEqual(byStore["alza.hu"].programs);
  });

  it("returns empty results gracefully when SerpBudgetExceeded or missing key is thrown", async () => {
    setSerpTransport(async () => {
      throw new SerpBudgetExceeded(200, 200);
    });

    const res1 = await lookupCouponsBatch([{ url: "https://www.emag.hu/product", price: 50000 }]);
    expect(res1["emag.hu"]).toMatchObject({
      store: "emag.hu",
      coupons: [],
      activeCoupons: [],
      programs: [],
    });

    setSerpTransport(async () => {
      throw new Error("SERPAPI_API_KEY is not set");
    });

    const res2 = await lookupCouponsBatch([{ url: "https://www.pcx.hu/product", price: 50000 }]);
    expect(res2["pcx.hu"]).toMatchObject({
      store: "pcx.hu",
      coupons: [],
      activeCoupons: [],
      programs: [],
    });
  });
});
