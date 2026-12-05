import { CaptureInput } from "@lurk/shared";

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === "lurk:tab" && sender.tab?.id) {
    respond({ tabId: sender.tab.id });
    return;
  }
  if (message?.type !== "lurk:save") return;
  const editor = chrome.runtime.getURL("popup.html");
  const fromEditor = !!sender.url && sender.url.split("?")[0] === editor;
  const fromPage =
    !!sender.tab?.id && !!sender.url && /^https?:/.test(sender.url);
  if (!fromEditor && !fromPage) {
    respond({ ok: false, error: "Open the Lurk editor to save this product." });
    return;
  }
  const parsed = CaptureInput.safeParse(message.body);
  if (!parsed.success) {
    respond({
      ok: false,
      error:
        "Some product details are invalid. Check the name and price, then try again.",
    });
    return;
  }
  if (
    fromPage &&
    new URL(parsed.data.url).origin !== new URL(sender.url!).origin
  ) {
    respond({
      ok: false,
      error: "The product must belong to this shopping page.",
    });
    return;
  }
  // The background worker owns the localhost request, outside the shop's frame.
  void (async () => {
    try {
      const response = await fetch("http://localhost:3000/api/captures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data?.error?.message ?? `HTTP ${response.status}`);
      respond({ ok: true, data });
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Connection failed";
      respond({
        ok: false,
        error: `Couldn't reach the Lurk backend at localhost:3000 (${reason}).`,
      });
    }
  })();
  return true; // Keep the response channel open until the request completes.
});
