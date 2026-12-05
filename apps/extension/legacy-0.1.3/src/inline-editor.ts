import { LOGO, heartIcon } from "./branding";
import { canonicalizeUrl } from "../../../packages/shared/src/url";
import { collectPageData } from "./page-extract";
import { parseProduct, parsePrice, type ExtractedProduct } from "./parse";
import { idempotencyKey } from "./idempotency";

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
) {
  return Object.assign(
    document.createElement(tag),
    props,
  ) as HTMLElementTagNameMap[K];
}

/** Built with the page button, before any click: no iframe or extension-window load. */
export function createInlineEditor(panel: HTMLElement) {
  const heading = node("h2");
  const mark = node("span");
  mark.innerHTML = LOGO;
  mark.style.display = "inline-flex";
  heading.append(mark, document.createTextNode("Lurk"));
  const productBox = node("div", { className: "inline-product" });
  const photo = node("div", { className: "inline-photo", textContent: "◇" });
  const summary = node("div");
  const title = node("p", {
    className: "inline-title",
    textContent: "Your find",
  });
  const price = node("p", {
    className: "inline-meta",
    textContent: "Product details will appear here",
  });
  summary.append(title, price);
  productBox.append(photo, summary);
  const label = node("label", {
    textContent: "Why do you want it?",
    htmlFor: "lurk-comment",
  });
  const comment = node("textarea", {
    id: "lurk-comment",
    placeholder: "What made you want this?",
    maxLength: 1000,
  });
  const hint = node("p", {
    className: "inline-hint",
    textContent: "Optional. A little context makes the advice yours.",
  });
  const manual = node("div", { hidden: true });
  const nameInput = node("input", {
    placeholder: "Product name",
    maxLength: 500,
  });
  nameInput.setAttribute("aria-label", "Product name");
  const priceInput = node("input", {
    placeholder: "Price in Ft (optional)",
    inputMode: "numeric",
  });
  priceInput.setAttribute("aria-label", "Product price");
  manual.append(nameInput, priceInput);
  const save = node("button", {
    type: "button",
    className: "inline-primary",
    textContent: "Add to wishlist",
  });
  save.prepend(heartIcon());
  const status = node("p", { className: "inline-status" });
  status.setAttribute("role", "status");
  const open = node("a", {
    className: "inline-open",
    target: "_blank",
    rel: "noopener noreferrer",
    textContent: "Open in Lurk",
    hidden: true,
  });
  panel.append(
    heading,
    productBox,
    label,
    comment,
    hint,
    manual,
    save,
    status,
    open,
  );

  let product: ExtractedProduct | null = null;
  let ready: Promise<void> | null = null;
  let currentUrl = "";
  let draft = "";
  let edited = false;
  let saving = false;
  let saved = false;
  comment.addEventListener("input", () => {
    edited = true;
    if (draft) void chrome.storage.local.set({ [draft]: comment.value });
  });

  function prepare() {
    if (currentUrl === location.href && ready) return ready;
    currentUrl = location.href;
    product = null;
    edited = false;
    saved = false;
    comment.value = "";
    comment.disabled = false;
    save.disabled = false;
    save.replaceChildren(heartIcon(), document.createTextNode("Add to wishlist"));
    title.textContent = "Your find";
    price.textContent = "Product details will appear here";
    photo.replaceChildren(document.createTextNode("◇"));
    status.textContent = "";
    open.hidden = true;
    manual.hidden = true;
    draft = `draft:${canonicalizeUrl(currentUrl)}`;
    void chrome.storage.local
      .get(draft)
      .then((stored) => {
        if (!edited) comment.value = String(stored[draft] ?? "");
      })
      .catch(() => {});
    // Let the already-built editor paint before reading the retailer's metadata.
    ready = new Promise<void>((resolve) => {
      requestAnimationFrame(() =>
        setTimeout(() => {
          try {
            product = parseProduct(collectPageData(), canonicalizeUrl);
            title.textContent = product.title;
            price.textContent =
              product.price == null
                ? product.retailer
                : `${new Intl.NumberFormat().format(product.price)} ${product.currency ?? "HUF"} · ${product.retailer}`;
            if (product.imageUrl) {
              const image = node("img", {
                src: product.imageUrl,
                alt: product.title,
                referrerPolicy: "no-referrer",
              });
              image.addEventListener("error", () =>
                photo.replaceChildren(document.createTextNode("◇")),
              );
              photo.replaceChildren(image);
            }
            manual.hidden =
              product.price != null && product.extraction.title !== "document";
            nameInput.hidden = product.extraction.title !== "document";
            nameInput.value = product.title;
            priceInput.hidden = product.price != null;
          } catch {
            status.textContent =
              "Couldn't read this product. Close Lurk and refresh this page to try again.";
          }
          resolve();
        }, 0),
      );
    });
    return ready;
  }

  save.addEventListener("click", async () => {
    if (saving || saved) return;
    saving = true;
    save.disabled = true;
    comment.disabled = true;
    save.textContent = "Saving…";
    status.textContent = "";
    try {
      await ready;
      if (!product)
        throw new Error(
          "Product details aren't ready. Please refresh this page and try again.",
        );
      const p = product;
      const manualPrice = p.price == null ? parsePrice(priceInput.value) : null;
      const result = await chrome.runtime.sendMessage({
        type: "lurk:save",
        body: {
          url: p.url,
          title:
            (nameInput.hidden ? p.title : nameInput.value).trim() || p.retailer,
          brand: p.brand,
          model: p.model,
          gtin: p.gtin,
          imageUrl: p.imageUrl,
          details: p.details,
          price: p.price ?? manualPrice,
          currency:
            p.price != null ? p.currency : manualPrice != null ? "HUF" : null,
          comment: comment.value.trim() || null,
          extraction: p.extraction,
          idempotencyKey: await idempotencyKey(
            p.canonicalUrl,
            comment.value.trim(),
          ),
        },
      });
      if (!result?.ok)
        throw new Error(
          result?.error ??
            "Connection lost. Reload the extension and this page.",
        );
      saved = true;
      save.textContent = "Saved to wishlist";
      status.textContent = "Saved. Lurk is comparing offers.";
      open.href = `http://localhost:5173/wishlist/${encodeURIComponent(result.data.missionId)}`;
      open.hidden = false;
      void chrome.storage.local.remove(draft).catch(() => {});
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : "Couldn't save. Try again.";
      save.textContent = "Retry";
      save.disabled = false;
      comment.disabled = false;
    } finally {
      saving = false;
    }
  });

  return () => {
    void prepare();
    comment.focus();
  };
}
