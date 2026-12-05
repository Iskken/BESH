import { beforeEach, describe, expect, it } from "vitest";
import { canonicalizeUrl, createCapture } from "./captures";
import { getDb, resetDbForTests, schema } from "./db";
import { toCaptureView } from "./views";

const base = { url: "https://shop.example/p/1?utm_source=x#top", title: "Thing", extraction: {}, idempotencyKey: "key-12345678" };

describe("captures", () => {
  beforeEach(() => resetDbForTests());

  it("canonicalises URLs", () => {
    expect(canonicalizeUrl("https://Shop.Example/p/1/?utm_source=x&id=2#h")).toBe("https://shop.example/p/1?id=2");
  });

  it("creates exactly one mission per idempotency key", () => {
    const a = createCapture({ ...base, price: 12990, currency: "HUF" });
    const b = createCapture({ ...base, price: 12990, currency: "HUF" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.missionId).toBe(a.missionId);
    expect(getDb().select().from(schema.missions).all()).toHaveLength(1);
  });

  it("stores non-HUF prices as unknown with a warning", () => {
    const r = createCapture({ ...base, price: 50, currency: "EUR" });
    expect(r.warnings[0]).toContain("EUR");
    expect(getDb().select().from(schema.captures).get()?.price).toBeNull();
  });

  it("starts the mission as active + researching", () => {
    createCapture(base);
    const m = getDb().select().from(schema.missions).get();
    expect(m?.state).toBe("active");
    expect(m?.researchStatus).toBe("researching");
  });

  it("stores page details and returns them in the capture view", () => {
    const details = { description: "Compact drill.", availability: "in_stock" as const, rating: 4.5, reviewCount: 41, images: ["https://cdn.example/a.jpg"] };
    createCapture({ ...base, imageUrl: "https://cdn.example/a.jpg", details });
    const row = getDb().select().from(schema.captures).get()!;
    expect(toCaptureView(row).details).toEqual(details);
  });

  it("keeps details null when the extension sent none", () => {
    createCapture(base);
    expect(toCaptureView(getDb().select().from(schema.captures).get()!).details).toBeNull();
  });
});
