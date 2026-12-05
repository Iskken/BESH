import { beforeEach, describe, expect, it } from "vitest";
import { canonicalizeUrl, createCapture } from "./captures";
import { getDb, resetDbForTests, schema } from "./db";
import { toCaptureView } from "./views";

const base = { url: "https://shop.example/p/1?utm_source=x#top", title: "Thing", extraction: {}, idempotencyKey: "key-12345678" };

describe("captures", () => {
  beforeEach(async () => await resetDbForTests());

  it("canonicalises URLs", async () => {
    expect(canonicalizeUrl("https://Shop.Example/p/1/?utm_source=x&id=2#h")).toBe("https://shop.example/p/1?id=2");
  });

  it("creates exactly one mission per idempotency key", async () => {
    const a = await createCapture({ ...base, price: 12990, currency: "HUF" });
    const b = await createCapture({ ...base, price: 12990, currency: "HUF" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.missionId).toBe(a.missionId);
    expect((await (await getDb()).select().from(schema.missions))).toHaveLength(1);
  });

  it("stores non-HUF prices as unknown with a warning", async () => {
    const r = await createCapture({ ...base, price: 50, currency: "EUR" });
    expect(r.warnings[0]).toContain("EUR");
    expect((await (await getDb()).select().from(schema.captures))[0]?.price).toBeNull();
  });

  it("starts the mission as active + researching", async () => {
    await createCapture(base);
    const m = (await (await getDb()).select().from(schema.missions))[0];
    expect(m?.state).toBe("active");
    expect(m?.researchStatus).toBe("researching");
  });

  it("stores page details and returns them in the capture view", async () => {
    const details = { description: "Compact drill.", availability: "in_stock" as const, rating: 4.5, reviewCount: 41, images: ["https://cdn.example/a.jpg"] };
    await createCapture({ ...base, imageUrl: "https://cdn.example/a.jpg", details });
    const row = (await (await getDb()).select().from(schema.captures))[0]!;
    expect(toCaptureView(row).details).toEqual(details);
  });

  it("keeps details null when the extension sent none", async () => {
    await createCapture(base);
    expect(toCaptureView((await (await getDb()).select().from(schema.captures))[0]!).details).toBeNull();
  });
});
