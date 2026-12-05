import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  respond: (value: unknown) => void,
) => unknown;
let listener: Listener;
const fetchMock = vi.fn();
const body = {
  url: "https://shop.test/lamp",
  title: "Lamp",
  price: 1000,
  currency: "HUF",
  idempotencyKey: "test-save-key",
};
const editor = {
  url: "chrome-extension://test/popup.html?embedded=1&tabId=42",
};
beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("chrome", {
    runtime: {
      getURL: (path: string) => `chrome-extension://test/${path}`,
      onMessage: {
        addListener: (fn: Listener) => {
          listener = fn;
        },
      },
    },
  });
  await import("./background");
});
afterEach(() => vi.unstubAllGlobals());

describe("background saves", () => {
  it("keeps the message channel open and forwards editor saves to localhost", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ missionId: "mission-1" }),
    });
    const respond = vi.fn();
    expect(listener({ type: "lurk:save", body }, editor, respond)).toBe(true);
    await vi.waitFor(() =>
      expect(respond).toHaveBeenCalledWith({
        ok: true,
        data: { missionId: "mission-1" },
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/api/captures",
      expect.objectContaining({ method: "POST" }),
    );
  });
  it("returns connection errors to the editor so it can retry", async () => {
    fetchMock.mockRejectedValue(new Error("Failed to fetch"));
    const respond = vi.fn();
    listener({ type: "lurk:save", body }, editor, respond);
    await vi.waitFor(() =>
      expect(respond).toHaveBeenCalledWith({
        ok: false,
        error: expect.stringContaining("localhost:3000"),
      }),
    );
  });
  it("accepts saves from the inline editor on the product's own page", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ missionId: "inline-1" }),
    });
    const respond = vi.fn();
    listener(
      { type: "lurk:save", body },
      { url: "https://shop.test/lamp", tab: { id: 42 } as chrome.tabs.Tab },
      respond,
    );
    await vi.waitFor(() =>
      expect(respond).toHaveBeenCalledWith({
        ok: true,
        data: { missionId: "inline-1" },
      }),
    );
  });
  it("rejects cross-site save messages from shopping pages", () => {
    const respond = vi.fn();
    listener(
      { type: "lurk:save", body },
      {
        url: "https://other-shop.test/lamp",
        tab: { id: 42 } as chrome.tabs.Tab,
      },
      respond,
    );
    expect(respond).toHaveBeenCalledWith({
      ok: false,
      error: expect.any(String),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
