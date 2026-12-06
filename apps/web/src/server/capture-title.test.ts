import { describe, expect, it } from "vitest";
import { cleanCaptureTitle, titleFromUrl } from "./capture-title";

const BOGUS = "Product summary presents key product information Keyboard shortcut shift + ALT + opt + D";

describe("cleanCaptureTitle", () => {
  it("keeps a real title", () => {
    expect(cleanCaptureTitle("  Garmin Venu 3 ", "https://www.amazon.de/dp/B0C")).toBe("Garmin Venu 3");
  });
  it("replaces Amazon's hidden heading with the URL slug", () => {
    expect(cleanCaptureTitle(BOGUS, "https://www.amazon.de/Warnweste-Gelb-Reflektierend/dp/B07XYZ1234?th=1")).toBe("Warnweste Gelb Reflektierend");
  });
  it("falls back to the store name when the URL has no slug", () => {
    expect(cleanCaptureTitle(BOGUS, "https://www.amazon.de/dp/B07XYZ1234")).toBe("Product on amazon.de");
  });
  it("ignores an ASIN-only path segment", () => {
    expect(titleFromUrl("https://www.amazon.de/gp/product/B07XYZ1234")).toBeNull();
  });
});
