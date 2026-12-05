import { describe, expect, it } from "vitest";
import { shouldFetchStore, SUPPORTED_STORES, supportedStore, supportedStoreByName } from "./stores";

describe("supported stores", () => {
  it("has at least 10 stores, each with a sample product page on its own host", () => {
    expect(SUPPORTED_STORES.length).toBeGreaterThanOrEqual(10);
    for (const s of SUPPORTED_STORES) expect(supportedStore(s.sample)?.host).toBe(s.host);
  });
  it("matches with or without www, and only real subdomains", () => {
    expect(supportedStore("https://www.emag.hu/x")?.name).toBe("eMAG");
    expect(supportedStore("https://emag.hu/x")?.name).toBe("eMAG");
    expect(supportedStore("https://fakeemag.hu/x")).toBeNull();
    expect(supportedStore("https://www.alza.hu/x")).toBeNull();
  });
  it("discovery only fetches supported stores unless LIVE_STORES=all", () => {
    expect(shouldFetchStore("https://www.alza.hu/x")).toBe(false);
    expect(shouldFetchStore("https://www.pcx.hu/x")).toBe(true);
    process.env.LIVE_STORES = "all";
    expect(shouldFetchStore("https://www.alza.hu/x")).toBe(true);
    delete process.env.LIVE_STORES;
  });
  it("recognises Google Shopping store labels", () => {
    expect(supportedStoreByName("Pepita.hu")?.host).toBe("pepita.hu");
    expect(supportedStoreByName("KameraPro.HU")?.host).toBe("kamerapro.hu");
    expect(supportedStoreByName("eMAG")?.host).toBe("emag.hu");
    expect(supportedStoreByName("Árukereső")).toBeNull();
    expect(supportedStoreByName("Alza.hu")).toBeNull();
  });
});
