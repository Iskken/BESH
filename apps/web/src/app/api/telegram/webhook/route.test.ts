import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDbForTests } from "@/server/db";

const handled: number[] = [];
vi.mock("@/server/agent/telegram-bot", () => ({ handleUpdate: async (u: { update_id: number }) => void handled.push(u.update_id) }));
// Outside a Next.js request, run after() work right away.
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn() }));

const { POST } = await import("./route");
const call = (body: object, secret?: string) =>
  POST(new Request("http://x/api/telegram/webhook", { method: "POST", headers: secret ? { "x-telegram-bot-api-secret-token": secret } : {}, body: JSON.stringify(body) }));

beforeEach(async () => {
  await resetDbForTests();
  handled.length = 0;
  process.env.TELEGRAM_WEBHOOK_SECRET = "s3cret";
});
afterEach(() => {
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
});

describe("Telegram webhook", () => {
  it("refuses requests without Telegram's secret header", async () => {
    expect((await call({ update_id: 1 })).status).toBe(401);
    expect((await call({ update_id: 1 }, "wrong")).status).toBe(401);
    expect(handled).toEqual([]);
  });
  it("handles each update once, even when Telegram delivers it twice", async () => {
    expect((await call({ update_id: 7, message: { text: "hi" } }, "s3cret")).status).toBe(200);
    await call({ update_id: 7, message: { text: "hi" } }, "s3cret");
    await call({ update_id: 8, message: { text: "hey" } }, "s3cret");
    expect(handled).toEqual([7, 8]);
  });
  it("without a configured secret, nothing gets in", async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    expect((await call({ update_id: 9 }, "")).status).toBe(401);
  });
});
