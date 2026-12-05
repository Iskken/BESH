import { canonicalizeUrl, format, huf } from "@lurk/shared";
import { collectPageData, type RawPageData } from "./page-extract";
import { parseProduct, parsePrice, type ExtractedProduct } from "./parse";
import { idempotencyKey } from "./idempotency";

const API = "http://localhost:3000";
const app = document.getElementById("app")!;
const productSlot = document.getElementById("product-slot")!;
const comment = document.getElementById("comment") as HTMLTextAreaElement;
const button = document.getElementById("save") as HTMLButtonElement;
const status = document.getElementById("status")!;
let commentEdited = false;
comment.addEventListener("input", () => { commentEdited = true; });
const embedded = new URLSearchParams(location.search).has("embedded");
if (embedded) {
  document.getElementById("close")!.hidden = true;
  document.body.style.width = "100%";
} else
  document
    .getElementById("close")!
    .addEventListener("click", () => window.close());

const TAG_ICON =
  '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 12.2V4.5A1.5 1.5 0 0 1 4.5 3h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-7.1 7.1a1.5 1.5 0 0 1-2.1 0z"/><circle cx="7.8" cy="7.8" r="1.4"/></svg>';

const draftKey = (p: ExtractedProduct) => `draft:${p.canonicalUrl}`;

/* Sign in with Telegram: the extension saves to YOUR account only after you prove it with a code from the bot. */
const SESSION_KEY = "lurk_session";
async function getSession(): Promise<string | null> {
  return ((await chrome.storage.local.get(SESSION_KEY))[SESSION_KEY] as string | undefined) ?? null;
}
async function post<T>(path: string, body: unknown, token?: string | null): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { "X-Lurk-Session": token } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await chrome.storage.local.remove(SESSION_KEY);
    throw Object.assign(new Error("Please sign in again."), { signIn: true });
  }
  if (!res.ok) throw new Error(data?.error?.message ?? `HTTP ${res.status}`);
  return data as T;
}

/** Shows the sign-in form; resolves once signed in. */
function renderSignIn(): Promise<void> {
  // The sign-in form takes over the popup; the product slots come back once signed in.
  const original = [...app.childNodes];
  return new Promise((resolve) => {
    const done = () => {
      app.replaceChildren(...original);
      resolve();
    };
    const username = el("input", { placeholder: "@yourname", autocomplete: "username" });
    const code = el("input", { placeholder: "6-digit code", inputMode: "numeric", autocomplete: "one-time-code" });
    const msg = el("p", { className: "hint" });
    const button = el("button", { className: "primary", type: "button", textContent: "Send me a code" });
    const codeLabel = el("label", { className: "label", textContent: "Code from @lurkagentbot" });
    codeLabel.hidden = true;
    code.hidden = true;
    let step: "username" | "code" = "username";
    button.addEventListener("click", async () => {
      button.disabled = true;
      msg.textContent = "";
      try {
        if (step === "username") {
          const r = await post<{ sentTo: string }>("/api/auth/start", { username: username.value });
          step = "code";
          codeLabel.hidden = false;
          code.hidden = false;
          code.focus();
          button.textContent = "Sign in";
          msg.textContent = `Code sent to ${r.sentTo} in Telegram.`;
        } else {
          const r = await post<{ token: string }>("/api/auth/verify", { username: username.value, code: code.value.trim(), client: "extension" });
          await chrome.storage.local.set({ [SESSION_KEY]: r.token });
          done();
          return;
        }
      } catch (e) {
        msg.textContent = (e as Error).message;
      }
      button.disabled = false;
    });
    app.replaceChildren(
      el("div", { className: "head" }, el("p", { className: "title", textContent: "Sign in with Telegram" }), el("p", { className: "meta", textContent: "Lurk saves to your own wishlist. New? Message @lurkagentbot on Telegram first." })),
      el("label", { className: "label", textContent: "Your Telegram @username" }),
      username,
      codeLabel,
      code,
      button,
      msg,
    );
    username.focus();
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  e.append(...children);
  return e;
}

async function readActiveTab(): Promise<RawPageData> {
  // `?tabId=` lets automated tests open popup.html as a page and point it at a tab.
  const forced = Number(new URLSearchParams(location.search).get("tabId"));
  const tabId =
    forced ||
    (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (!tabId) throw new Error("No active tab");
  if (embedded)
    return (await chrome.tabs.sendMessage(tabId, {
      type: "lurk:collect",
    })) as RawPageData;
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: collectPageData,
  });
  if (!res?.result) throw new Error("Couldn't read this page");
  return res.result as RawPageData;
}

function priceLabel(p: ExtractedProduct): string {
  if (p.price == null) return "price not found";
  if ((p.currency ?? "HUF").toUpperCase() === "HUF")
    return format(huf(p.price));
  return `${p.price} ${p.currency}`;
}

const AVAILABILITY: Record<string, [string, string]> = {
  in_stock: ["In stock", "moss"],
  out_of_stock: ["Out of stock", "rust"],
  preorder: ["Pre-order", "rust"],
  limited: ["Limited stock", "rust"],
};

/** Small facts shown under the product, all read from the page. Plain text only (textContent). */
function productFacts(p: ExtractedProduct): [string, string][] {
  const d = p.details;
  const out: [string, string][] = [];
  if (d.availability) out.push(AVAILABILITY[d.availability]);
  if (d.rating != null) out.push([`Rated ${d.rating.toFixed(1)}/5`, ""]);
  if (d.category) out.push([d.category.split(" › ").pop()!, ""]);
  return out.slice(0, 4);
}

function render(p: ExtractedProduct) {
  const titleInput = el("input", { value: p.title });
  const priceInput = el("input", {
    placeholder: "Price in Ft (optional)",
    inputMode: "numeric",
  });
  // Render first; disk-backed draft restoration must not delay the comment box.
  void chrome.storage.local
    .get(draftKey(p))
    .then((stored) => {
      if (!commentEdited) comment.value = String(stored[draftKey(p)] ?? "");
    })
    .catch(() => {
      /* The form remains usable if local storage is unavailable. */
    });
  if (commentEdited) void chrome.storage.local.set({ [draftKey(p)]: comment.value });
  comment.addEventListener("input", () => {
    void chrome.storage.local.set({ [draftKey(p)]: comment.value });
  });

  // Product photo: try each candidate in turn; the one that loads is what we save.
  const thumb = el("div", { className: "thumb" });
  const candidates = [
    ...new Set(
      [p.imageUrl, ...(p.details.images ?? [])].filter((u): u is string => !!u),
    ),
  ];
  let imageUrl: string | null = null;
  const tryImage = (i: number) => {
    if (i >= candidates.length) {
      imageUrl = null;
      thumb.innerHTML = TAG_ICON;
      return;
    }
    const img = el("img", {
      src: candidates[i],
      alt: "",
      referrerPolicy: "no-referrer",
    });
    img.addEventListener("load", () => (imageUrl = candidates[i]));
    img.addEventListener("error", () => tryImage(i + 1));
    thumb.replaceChildren(img);
  };
  tryImage(0);

  const facts = productFacts(p);
  const price =
    p.price == null
      ? el("span", { textContent: "Price not found" })
      : el("b", { textContent: priceLabel(p) });
  const productCard = el(
    "section",
    { className: "head" },
    el(
      "div",
      { className: "product" },
      thumb,
      el(
        "div",
        {},
        el("p", { className: "title", textContent: p.title }),
        el("p", { className: "meta" }, price, ` · ${p.retailer}`),
      ),
    ),
    ...(facts.length
      ? [
          el(
            "p",
            { className: "facts" },
            ...facts.flatMap(([text, tone], i) => [
              ...(i ? [" · "] : []),
              el("span", { className: tone, textContent: text }),
            ]),
          ),
        ]
      : []),
    ...(p.extraction.title === "document"
      ? [
          el("label", { textContent: "Product name" }),
          titleInput,
          el("p", {
            className: "hint",
            textContent:
              "We couldn't read product details here, so check the name.",
          }),
        ]
      : []),
    ...(p.price == null
      ? [el("label", { textContent: "Price" }), priceInput]
      : []),
  );

  // Hydrate only the product slot; the comment field never moves or remounts.
  productSlot.replaceChildren(productCard);
  productSlot.setAttribute("aria-busy", "false");
  button.disabled = false;

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Saving…";
    status.replaceChildren();
    comment.disabled = true;
    titleInput.disabled = true;
    priceInput.disabled = true;
    try {
      const manualPrice = p.price == null ? parsePrice(priceInput.value) : null;
      const extraction: Record<string, string> = { ...p.extraction };
      if (manualPrice != null) extraction.price = "manual";
      if (p.extraction.title === "document" && titleInput.value !== p.title)
        extraction.title = "manual";
      const body = {
        url: p.url,
        title:
          (p.extraction.title === "document"
            ? titleInput.value
            : p.title
          ).trim() || p.retailer,
        brand: p.brand,
        model: p.model,
        gtin: p.gtin,
        imageUrl: imageUrl ?? p.imageUrl,
        details: p.details,
        price: p.price ?? manualPrice,
        currency:
          p.price != null ? p.currency : manualPrice != null ? "HUF" : null,
        comment: comment.value.trim() || null,
        extraction,
        idempotencyKey: await idempotencyKey(
          p.canonicalUrl,
          comment.value.trim(),
        ),
      };
      const result = await chrome.runtime.sendMessage({ type: "lurk:save", body, session: await getSession() });
      if (result?.status === 401) {
        await chrome.storage.local.remove(SESSION_KEY);
        throw Object.assign(new Error("Please sign in again."), { signIn: true });
      }
      if (!result?.ok) throw new Error(result?.error ?? "The extension connection was lost. Reload the extension and this page.");
      const data = result.data;
      // Durable acceptance confirmed → only now drop the draft.
      void chrome.storage.local.remove(draftKey(p)).catch(() => {});
      const link = el("a", {
        className: "open",
        href: `http://localhost:5173/wishlist/${encodeURIComponent(data.missionId)}`,
        target: "_blank",
        textContent: "Open in lurk",
      });
      status.replaceChildren(
        el(
          "div",
          { className: "notice ok" },
          el("p", {
            className: "strong",
            textContent: "Saved. Your agent is comparing offers.",
          }),
          link,
          ...((data.warnings ?? []) as string[]).map((w) =>
            el("p", { className: "warn", textContent: w }),
          ),
        ),
      );
      button.textContent = "Saved";
      button.classList.add("done");
    } catch (e) {
      if ((e as { signIn?: boolean }).signIn) {
        await renderSignIn();
        await render(p);
        return;
      }
      status.replaceChildren(
        el(
          "div",
          { className: "notice error" },
          el("p", {
            className: "strong",
            textContent: `Couldn't save: ${(e as Error).message}`,
          }),
          el("p", {
            className: "hint",
            textContent:
              "Your comment is kept. Is the Lurk app running on localhost:3000?",
          }),
        ),
      );
      comment.disabled = false;
      titleInput.disabled = false;
      priceInput.disabled = false;
      button.disabled = false;
      button.textContent = "Retry";
    }
  });
}

(async () => {
  try {
    if (!(await getSession())) await renderSignIn();
    const raw = await readActiveTab();
    // The form is already visible; load product data without replacing it.
    render(parseProduct(raw, canonicalizeUrl));
  } catch (e) {
    productSlot.setAttribute("aria-busy", "false");
    productSlot.replaceChildren(el("p", {
      className: "head meta",
      textContent: "Couldn't read this product. Open a product page and try again.",
    }));
    status.textContent = (e as Error).message;
  }
})();
