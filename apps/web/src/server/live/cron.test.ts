import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GET, maxDuration } from "@/app/api/cron/daily/route";
import { resetDbForTests } from "../db";
import { isCronAuthorized } from "./cron-auth";

const req = (auth?: string) => new Request("http://localhost:3000/api/cron/daily", { headers: auth ? { authorization: auth } : {} });
const saved = process.env.CRON_SECRET;
afterEach(() => {
  if (saved === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = saved;
});

describe("GET /api/cron/daily", () => {
  it("401 without the header or with a wrong one", async () => {
    process.env.CRON_SECRET = "test-secret-123456";
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    expect((await GET(req("test-secret-123456"))).status).toBe(401);
  });

  it("401 when CRON_SECRET is unset, whatever the header says", async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer "))).status).toBe(401);
    expect((await GET(req("Bearer undefined"))).status).toBe(401);
    expect(isCronAuthorized(req("Bearer "), "")).toBe(false);
  });

  it("200 with the right header and a JSON summary", async () => {
    await resetDbForTests();
    process.env.CRON_SECRET = "test-secret-123456";
    const res = await GET(req("Bearer test-secret-123456"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checked: 0, changed: 0, failed: 0, newStores: 0, skippedForDeadline: 0 });
  });

  it("uses the Hobby plan's maximum duration", () => {
    expect(maxDuration).toBe(300);
  });
});

/** Expand one cron field into the values it matches. */
function expand(field: string, min: number, max: number): number[] {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const [range, stepStr] = part.split("/");
    const step = stepStr ? Number(stepStr) : 1;
    const [lo, hi] = range === "*" ? [min, max] : range.includes("-") ? range.split("-").map(Number) : [Number(range), stepStr ? max : Number(range)];
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return [...out];
}

describe("vercel.json (Vercel Hobby: at most one run per day)", () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "vercel.json"), "utf8"));

  it("has exactly one cron, pointing at the daily route", () => {
    expect(config.crons).toEqual([{ path: "/api/cron/daily", schedule: "0 18 * * *" }]);
  });

  it("its schedule fires at most once a day", () => {
    for (const c of config.crons) {
      const [minute, hour] = c.schedule.trim().split(/\s+/);
      expect(expand(minute, 0, 59)).toHaveLength(1);
      expect(expand(hour, 0, 23)).toHaveLength(1);
    }
  });
});
