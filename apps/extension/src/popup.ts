import { canonicalizeUrl, format, huf } from "@lurk/shared";
import { collectPageData, type RawPageData } from "./page-extract";
import { parseProduct, parsePrice, type ExtractedProduct } from "./parse";
import { idempotencyKey } from "./idempotency";

const API = "http://localhost:3000";
const app = document.getElementById("app")!;
document.getElementById("close")!.addEventListener("click", () => window.close());

const draftKey = (p: ExtractedProduct) => `draft:${p.canonicalUrl}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  e.append(...children);
  return e;
}

async function readActiveTab(): Promise<RawPageData> {
  // `?tabId=` lets automated tests open popup.html as a page and point it at a tab.
  const forced = Number(new URLSearchParams(location.search).get("tabId"));
  const tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (!tabId) throw new Error("No active tab");
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: collectPageData });
  if (!res?.result) throw new Error("Couldn't read this page");
  return res.result as RawPageData;
}

function priceLabel(p: ExtractedProduct): string {
  if (p.price == null) return "price not found";
  if ((p.currency ?? "HUF").toUpperCase() === "HUF") return format(huf(p.price));
  return `${p.price} ${p.currency}`;
}

async function render(p: ExtractedProduct) {
  const stored = await chrome.storage.local.get(draftKey(p));
  const draft = (stored[draftKey(p)] as string | undefined) ?? "";

  const titleInput = el("input", { value: p.title });
  const comment = el("textarea", { placeholder: "e.g. Need to assemble my wardrobe but this seems expensive.", value: draft, maxLength: 1000 });
  const priceInput = el("input", { placeholder: "Price in Ft (optional)", inputMode: "numeric" });
  const button = el("button", { className: "primary", type: "button", textContent: "Add to wishlist" });
  const status = el("div");

  comment.addEventListener("input", () => {
    void chrome.storage.local.set({ [draftKey(p)]: comment.value });
  });

  const titleBlock =
    p.extraction.title === "document"
      ? [el("label", { textContent: "Product name" }), titleInput, el("p", { className: "hint", textContent: "We couldn't read product details here; check the name." })]
      : [el("p", { className: "title", textContent: p.title })];

  app.replaceChildren(
    ...titleBlock,
    el("p", { className: "meta", textContent: `${priceLabel(p)} · ${p.retailer}` }),
    ...(p.price == null ? [el("label", { textContent: "Price" }), priceInput] : []),
    el("label", { textContent: "What made you want this?" }),
    comment,
    el("p", { className: "hint", textContent: "Optional" }),
    button,
    el("p", { className: "hint", textContent: "We'll take it from here." }),
    status,
  );

  button.addEventListener("click", async () => {
    button.disabled = true;
    status.replaceChildren(el("p", { className: "muted", textContent: "Saving…" }));
    const manualPrice = p.price == null ? parsePrice(priceInput.value) : null;
    const extraction: Record<string, string> = { ...p.extraction };
    if (manualPrice != null) extraction.price = "manual";
    if (p.extraction.title === "document" && titleInput.value !== p.title) extraction.title = "manual";
    const body = {
      url: p.url,
      title: (p.extraction.title === "document" ? titleInput.value : p.title).trim() || p.retailer,
      brand: p.brand,
      model: p.model,
      gtin: p.gtin,
      imageUrl: p.imageUrl,
      price: p.price ?? manualPrice,
      currency: p.price != null ? p.currency : manualPrice != null ? "HUF" : null,
      comment: comment.value.trim() || null,
      extraction,
      idempotencyKey: await idempotencyKey(p.canonicalUrl, comment.value.trim()),
    };
    try {
      const res = await fetch(`${API}/api/captures`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? `HTTP ${res.status}`);
      // Durable acceptance confirmed → only now drop the draft.
      await chrome.storage.local.remove(draftKey(p));
      const link = el("a", { href: `${API}/missions/${data.missionId}`, target: "_blank", textContent: "Open in Lurk" });
      status.replaceChildren(
        el("p", { className: "ok", textContent: "Saved. We'll take it from here." }),
        link,
        ...((data.warnings ?? []) as string[]).map((w) => el("p", { className: "warn", textContent: w })),
      );
      button.textContent = "Saved";
    } catch (e) {
      status.replaceChildren(
        el("p", { className: "error", textContent: `Couldn't save: ${(e as Error).message}. Your comment is kept — try again.` }),
        el("p", { className: "hint", textContent: "Is the Lurk app running on localhost:3000?" }),
      );
      button.disabled = false;
      button.textContent = "Retry";
    }
  });
}

(async () => {
  try {
    const raw = await readActiveTab();
    await render(parseProduct(raw, canonicalizeUrl));
  } catch (e) {
    app.replaceChildren(
      el("p", { className: "error", textContent: "Open a product page, then click lurk. again." }),
      el("p", { className: "hint", textContent: (e as Error).message }),
    );
  }
})();
