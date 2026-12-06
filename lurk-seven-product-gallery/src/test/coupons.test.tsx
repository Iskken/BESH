import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fetchStoreCoupons,
  MainCouponBanner,
  storeKeyOf,
  type StoreCouponsResult,
} from "@/components/lurk/CouponBadge";
import { OptionCard } from "@/components/lurk/OptionCard";
import type { ItemOption } from "@/lib/wishlist";

afterEach(cleanup);

const emptyResult: StoreCouponsResult = {
  store: "alza.hu",
  coupons: [],
  activeCoupons: [],
  programs: [],
  checkedAt: "2026-12-06T10:00:00Z",
};

const sampleResult: StoreCouponsResult = {
  store: "alza.hu",
  coupons: [],
  activeCoupons: [
    {
      code: "EXTRA10",
      discountText: "10%",
      description: "10% off electronics",
      minSpend: null,
      currency: "HUF",
      expiresAt: null,
      source: "alza.hu",
      sourceUrl: "https://www.alza.hu/promo",
      verified: true,
      active: true,
      disableReason: null,
    },
    {
      code: "SAVE5",
      discountText: "5%",
      description: "5% off orders",
      minSpend: 10000,
      currency: "HUF",
      expiresAt: null,
      source: "alza.hu",
      sourceUrl: "https://www.alza.hu/deals",
      verified: true,
      active: true,
      disableReason: null,
    },
  ],
  programs: [
    {
      name: "AlzaPlus+",
      kind: "loyalty",
      description: "Free delivery on eligible orders",
      url: "https://www.alza.hu/alzaplus",
      store: "alza.hu",
    },
  ],
  checkedAt: "2026-12-06T10:00:00Z",
};

const sampleOption: ItemOption = {
  key: "same:alza:0",
  kind: "same",
  name: "Sony WH-1000XM5",
  brand: "Sony",
  store: "alza.hu",
  image: null,
  url: "https://www.alza.hu/sony-wh-1000xm5",
  price: 119990,
  detail: "Free delivery · In stock",
  vsSaved: -5000,
  tags: ["same-product"],
};

describe("storeKeyOf", () => {
  it("normalizes URL hostnames and store names consistently", () => {
    expect(storeKeyOf("https://www.Alza.hu/product/123", null)).toBe("alza.hu");
    expect(storeKeyOf(null, " www.alza.hu ")).toBe("alza.hu");
    expect(storeKeyOf(null, "IKEA")).toBe("ikea");
  });
});

describe("MainCouponBanner", () => {
  it("returns empty DOM when result is null or has 0 active coupons and 0 programs", () => {
    const { container, rerender } = render(<MainCouponBanner result={null} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<MainCouponBanner result={emptyResult} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<MainCouponBanner result={null} loading />);
    expect(screen.getByText(/Checking coupons & loyalty/i)).toBeInTheDocument();
  });

  it("fetchStoreCoupons uses CORS-safe fetch options without credentials include", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ byStore: { "alza.hu": sampleResult } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const res = await fetchStoreCoupons([{ url: "https://www.alza.hu/item", price: 50000 }]);
      expect(res["alza.hu"]).toEqual(sampleResult);
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.credentials).toBeUndefined();
      expect(init.cache).toBe("no-store");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders summary pill and expands on click to show codes and program link", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<MainCouponBanner result={sampleResult} />);

    const toggle = screen.getByRole("button", { name: /2 coupons found · AlzaPlus\+/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("EXTRA10")).not.toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("EXTRA10")).toBeInTheDocument();
    expect(screen.getByText("SAVE5")).toBeInTheDocument();

    const programLink = screen.getByRole("link", { name: /Program details/i });
    expect(programLink).toHaveAttribute("href", "https://www.alza.hu/alzaplus");
    expect(programLink).toHaveAttribute("target", "_blank");

    fireEvent.click(screen.getByRole("button", { name: "Copy code EXTRA10" }));
    expect(writeText).toHaveBeenCalledWith("EXTRA10");
  });
});

describe("OptionCard with coupons", () => {
  it("renders no coupon badge when coupons is null or empty", () => {
    const { rerender } = render(<OptionCard option={sampleOption} coupons={null} />);
    expect(screen.queryByText(/coupon|loyalty/i)).not.toBeInTheDocument();

    rerender(<OptionCard option={sampleOption} coupons={emptyResult} />);
    expect(screen.queryByText(/coupon|loyalty/i)).not.toBeInTheDocument();
  });

  it("renders a non-interactive coupon pill below the price when coupons or programs exist", () => {
    const couponsOnly: StoreCouponsResult = {
      ...sampleResult,
      programs: [],
    };
    const { container, rerender } = render(
      <OptionCard option={sampleOption} coupons={couponsOnly} />,
    );
    expect(screen.getByText("Coupons found")).toBeInTheDocument();
    // Ensure OptionCard's <a> wrapper does not contain nested <button> or <a> elements
    expect(container.querySelectorAll("a a, a button")).toHaveLength(0);

    rerender(<OptionCard option={sampleOption} coupons={sampleResult} />);
    expect(screen.getByText("Coupons & loyalty")).toBeInTheDocument();

    const programOnly: StoreCouponsResult = {
      ...emptyResult,
      programs: [
        {
          name: "Very Long Store Loyalty Membership Program Name",
          kind: "loyalty",
          description: "Member discounts",
          url: "https://www.alza.hu/loyalty",
          store: "alza.hu",
        },
      ],
    };
    rerender(<OptionCard option={sampleOption} coupons={programOnly} />);
    expect(screen.getByText("Loyalty program")).toBeInTheDocument();
  });
});
