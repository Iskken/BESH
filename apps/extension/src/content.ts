import { heartIcon } from "./branding";
import { createInlineEditor } from "./inline-editor";
import { collectPageData } from "./page-extract";

// Read the page only when the user explicitly opens Lurk.
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type === "lurk:collect") respond(collectPageData());
});

let host: HTMLDivElement | null = null;
let target: HTMLElement | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
const CART_LABEL =
  /\b(add to (?:cart|bag|basket)|buy now|kosárba|warenkorb|ajouter au panier|añadir al carrito|aggiungi al carrello)\b/i;

function mount() {
  if (host?.isConnected && target?.isConnected) return;
  host?.remove();
  const cart = Array.from(
    document.querySelectorAll<HTMLElement>(
      'button, input[type="submit"], input[type="button"], [role="button"]',
    ),
  ).find((button) => {
    const label =
      `${button.textContent ?? ""} ${button.getAttribute("aria-label") ?? ""} ${button instanceof HTMLInputElement ? button.value : ""}`.trim();
    const rect = button.getBoundingClientRect();
    return (
      label.length < 160 &&
      CART_LABEL.test(label) &&
      rect.width > 40 &&
      rect.height > 20 &&
      getComputedStyle(button).visibility !== "hidden"
    );
  });
  if (!cart) return;
  target = cart;
  const style = getComputedStyle(cart);
  host = document.createElement("div");
  host.style.cssText =
    "display:block;width:100%;margin-top:8px;grid-column:1 / -1;flex-basis:100%;";
  const root = host.attachShadow({ mode: "closed" });
  const css = document.createElement("style");
  css.textContent = `
    :host { color-scheme:light; }
    * { box-sizing:border-box; }
    button { cursor:pointer; }
    .save { display:flex;align-items:center;justify-content:center;gap:8px;transition:filter .15s,transform .15s; }
    .save:hover { filter:brightness(.94); }
    .save:active { transform:scale(.98); }
    button:focus-visible { outline:3px solid #6c63ff;outline-offset:3px; }
    .panel { position:fixed;z-index:2147483647;right:20px;bottom:20px;width:min(380px,calc(100vw - 24px));max-height:calc(100dvh - 40px);padding:20px;border:1px solid #e7e1f4;border-radius:24px;overflow:auto;background:#ffffff;color:#24212b;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 12px 60px #0003; }
    .panel[hidden] { display:none; }
    .panel h2 { display:flex;align-items:center;gap:8px;margin:0 40px 18px 0;font-size:18px;letter-spacing:-.4px; }
    .inline-primary { display:flex;align-items:center;justify-content:center;gap:8px; }
    .inline-primary:hover { background:#6841d1; }
    .panel textarea:focus,.panel input:focus { outline:2px solid #7850e8;outline-offset:2px; }
    .inline-product { border-radius:16px;background:#faf8ff;padding:12px; }
    .inline-product { display:flex;gap:12px;align-items:center;min-height:84px;margin-bottom:16px; }
    .inline-photo { display:grid;place-items:center;flex:none;width:64px;height:64px;border-radius:12px;overflow:hidden;background:#f2eef9; }
    .inline-photo img { width:100%;height:100%;object-fit:contain; }
    .inline-title { margin:0;font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden; }
    .inline-meta,.inline-hint { margin:5px 0;color:#81798e;font-size:12px; }
    .panel label { display:block;margin-bottom:8px;font-weight:600; }
    .panel textarea,.panel input { width:100%;padding:12px;border:1px solid #e3ddec;border-radius:14px;background:#faf9fc;color:#24212b;font:inherit; }
    .panel textarea { display:block;height:100px;resize:vertical; }
    .panel input { margin-top:8px; }
    .inline-primary { width:100%;height:44px;margin-top:16px;border:0;border-radius:14px;background:#7850e8;color:white;font:inherit;font-weight:600; }
    .inline-primary:disabled { opacity:.65;cursor:default; }
    .inline-status { margin:10px 0 0;font-size:13px; }
    .inline-status:empty { display:none; }
    .inline-open { display:inline-block;margin-top:10px;color:#7850e8;font-weight:600; }
    [hidden] { display:none!important; }
    .close { position:absolute;right:12px;top:10px;width:30px;height:30px;border:0;border-radius:50%;background:#f2eef9;color:#6b627b;font:20px sans-serif; }
  `;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "save";
  button.append(heartIcon(), document.createTextNode("Add to Lurk"));
  button.setAttribute("aria-expanded", "false");
  Object.assign(button.style, {
    width: "100%",
    minHeight: `${Math.max(cart.getBoundingClientRect().height, 44)}px`,
    background: "#7850e8",
    color: "#ffffff",
    border: "1px solid #7850e8",
    borderRadius: style.borderRadius,
    font: style.font,
    padding: style.padding,
  });
  const panel = document.createElement("div");
  panel.className = "panel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Save to Lurk");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "close";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close Lurk");
  function dismiss() {
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.focus();
  }
  close.addEventListener("click", dismiss);
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismiss();
  });
  panel.append(close);
  const openEditor = createInlineEditor(panel);
  button.addEventListener("click", () => {
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    openEditor();
  });
  root.append(css, button, panel);
  cart.insertAdjacentElement("afterend", host);
}

mount();
new MutationObserver(() => {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(mount, 300);
}).observe(document.documentElement, { childList: true, subtree: true });
