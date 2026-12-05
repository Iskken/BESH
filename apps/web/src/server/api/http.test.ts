import { afterEach, describe, expect, it } from "vitest";
import { corsHeaders } from "./http";

const from = (origin: string) => corsHeaders(new Request("http://x/api/ui/state", { headers: { origin } }))["Access-Control-Allow-Origin"];

afterEach(() => {
  delete process.env.LURK_WEB_ORIGINS;
});

describe("CORS", () => {
  it("allows the extension, local dev, and only the deployed websites listed in LURK_WEB_ORIGINS", () => {
    process.env.LURK_WEB_ORIGINS = "https://lurk-gallery.vercel.app/, https://lurk.example";
    expect(from("chrome-extension://abc")).toBe("chrome-extension://abc");
    expect(from("http://localhost:8080")).toBe("http://localhost:8080");
    expect(from("https://lurk-gallery.vercel.app")).toBe("https://lurk-gallery.vercel.app");
    expect(from("https://lurk.example")).toBe("https://lurk.example");
    expect(from("https://evil.example")).toBe("http://localhost:3000");
  });
});
