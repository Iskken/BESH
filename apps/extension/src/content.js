// Recovered from the v0.1.10 build (its source was never committed): the app code of this entry point,
// in the bundle's order, with section comments naming the original files. Edit freely.
import { canonicalizeUrl } from "@lurk/shared";

// src/capture.ts
var API = __LURK_API__;
function captureFields(product) {
  return {
    url: product.url,
    title: product.title,
    brand: product.brand,
    model: product.model,
    gtin: product.gtin,
    imageUrl: product.imageUrl,
    details: product.details,
    price: product.price,
    currency: product.currency,
    extraction: product.extraction
  };
}

// src/parse.ts
var str = (v) => {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number") return String(v);
  return null;
};
function nameOf(v) {
  if (Array.isArray(v)) return nameOf(v[0]);
  if (v && typeof v === "object") return str(v.name);
  return str(v);
}
function imagesOf(v) {
  if (Array.isArray(v)) return v.flatMap(imagesOf);
  if (v && typeof v === "object") {
    const u2 = str(v.url) ?? str(v.contentUrl);
    return u2 ? [u2] : [];
  }
  const u = str(v);
  return u ? [u] : [];
}
function absoluteUrl(u, base) {
  try {
    const href = new URL(u.trim(), base).href;
    return /^https?:/.test(href) ? href : null;
  } catch {
    return null;
  }
}
function cleanText(v, max = 600) {
  const s = str(v);
  if (!s) return null;
  const t = s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40))}\u2026`;
}
function availabilityOf(v) {
  const s = str(v)?.toLowerCase().replace(/^https?:\/\/schema\.org\//, "").replace(/[\s_-]/g, "");
  if (!s) return null;
  if (["instock", "onlineonly"].includes(s)) return "in_stock";
  if (["outofstock", "soldout", "discontinued", "oos"].includes(s)) return "out_of_stock";
  if (["preorder", "presale", "backorder"].includes(s)) return "preorder";
  if (["limitedavailability", "instoreonly"].includes(s)) return "limited";
  return null;
}
function ratingOf(product) {
  const r = product.aggregateRating;
  if (!r || typeof r !== "object") return { rating: null, reviewCount: null };
  const value = Number(str(r.ratingValue)?.replace(",", "."));
  const best = Number(str(r.bestRating)?.replace(",", ".") ?? 5) || 5;
  const count = Number(str(r.reviewCount) ?? str(r.ratingCount));
  const rating = Number.isFinite(value) && value > 0 ? Math.round(Math.min(5, value / best * 5) * 10) / 10 : null;
  return { rating, reviewCount: Number.isInteger(count) && count >= 0 ? count : null };
}
function breadcrumbsFromLd(blocks) {
  for (const b of blocks) {
    let parsed;
    try {
      parsed = JSON.parse(b);
    } catch {
      continue;
    }
    const list = flatten(parsed).find((n) => n["@type"] === "BreadcrumbList");
    const items = list?.itemListElement;
    if (Array.isArray(items)) {
      return items.map((i) => i && typeof i === "object" ? str(i.name) ?? nameOf(i.item) : null).filter((x) => !!x);
    }
  }
  return [];
}
function categoryFrom(crumbs, title) {
  const t = title.toLowerCase();
  const kept = crumbs.map((c) => c.trim()).filter((c) => c && !/^(home|főoldal|kezdőlap|start|shop)$/i.test(c) && c.toLowerCase() !== t && !t.startsWith(c.toLowerCase()));
  return kept.length ? kept.slice(-3).join(" \u203A ") : null;
}
function isProduct(n) {
  const t = n["@type"];
  const types = Array.isArray(t) ? t : [t];
  return types.some((x) => typeof x === "string" && x.toLowerCase() === "product");
}
function flatten(v, out = []) {
  if (Array.isArray(v)) v.forEach((x) => flatten(x, out));
  else if (v && typeof v === "object") {
    const n = v;
    out.push(n);
    if (n["@graph"]) flatten(n["@graph"], out);
  }
  return out;
}
function findJsonLdProduct(blocks) {
  for (const b of blocks) {
    let parsed;
    try {
      parsed = JSON.parse(b);
    } catch {
      continue;
    }
    const product = flatten(parsed).find(isProduct);
    if (product) return product;
  }
  return null;
}
function parsePrice(v) {
  const amount = priceAmount(v);
  return amount == null ? null : Math.round(amount);
}
function priceAmount(v) {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== "string") return null;
  let s = v.replace(/[\s\u00a0\u202f]/g, "").replace(/[^\d.,]/g, "");
  if (!s || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? "." : ",";
    const thou = dec === "." ? "," : ".";
    s = s.split(thou).join("").replace(dec, ".");
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? "," : ".";
    const parts = s.split(sep);
    const tail = parts[parts.length - 1];
    s = parts.length > 2 || tail.length === 3 ? parts.join("") : parts.join(".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function offerOf(product) {
  const offers = product.offers;
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const o of list) {
    if (!o || typeof o !== "object") continue;
    const n = o;
    const spec = n.priceSpecification ?? null;
    const price = priceAmount(n.price ?? n.lowPrice ?? spec?.price);
    if (price != null) return { price, currency: str(n.priceCurrency) ?? str(spec?.priceCurrency) };
  }
  return { price: null, currency: null };
}
function hostOf(url2) {
  try {
    return new URL(url2).hostname.replace(/^www\./, "");
  } catch {
    return url2;
  }
}
function parseProduct(raw, canonicalize) {
  const extraction = {};
  const url2 = raw.url;
  let canonicalUrl = canonicalize(url2);
  if (raw.canonical) {
    try {
      canonicalUrl = canonicalize(new URL(raw.canonical, url2).toString());
    } catch {
    }
  }
  const out = {
    url: url2,
    canonicalUrl,
    retailer: hostOf(url2),
    title: "",
    brand: null,
    model: null,
    gtin: null,
    imageUrl: null,
    price: null,
    currency: null,
    details: {},
    extraction
  };
  const set2 = (k, v, src) => {
    if (v == null || v === "" || out[k] != null && out[k] !== "") return;
    out[k] = v;
    extraction[k] = src;
  };
  const images = [];
  const p = findJsonLdProduct(raw.ldJson);
  if (p) {
    set2("title", str(p.name), "json_ld");
    set2("brand", nameOf(p.brand), "json_ld");
    set2("model", str(p.mpn) ?? nameOf(p.model), "json_ld");
    set2("gtin", str(p.gtin13) ?? str(p.gtin) ?? str(p.gtin12) ?? str(p.gtin14) ?? str(p.gtin8), "json_ld");
    const ldImages = imagesOf(p.image);
    set2("imageUrl", ldImages[0] ?? null, "json_ld");
    images.push(...ldImages);
    const o = offerOf(p);
    if (o.price != null) {
      set2("price", Math.round(o.price), "json_ld");
      out.observedPrice = o.price;
    }
    if (o.price != null) set2("currency", o.currency, "json_ld");
  }
  const m = raw.meta;
  set2("title", str(m["og:title"]), "og");
  const metaImage = str(m["og:image"]) ?? str(m["og:image:url"]) ?? str(m["og:image:secure_url"]) ?? str(m["twitter:image"]) ?? str(m["image"]);
  set2("imageUrl", metaImage, "og");
  if (metaImage) images.push(metaImage);
  const ogPrice = priceAmount(m["product:price:amount"] ?? m["og:price:amount"] ?? m["price"]);
  if (ogPrice != null) {
    const source = m["product:price:amount"] || m["og:price:amount"] ? "og" : "dom";
    if (out.price == null) out.observedPrice = ogPrice;
    set2("price", Math.round(ogPrice), source);
    set2("currency", str(m["product:price:currency"] ?? m["og:price:currency"] ?? m["priceCurrency"]), source);
  }
  set2("brand", str(m["product:brand"]), "og");
  set2("title", str(raw.h1), "dom");
  set2("imageUrl", raw.domImages?.[0] ?? null, "dom");
  images.push(...raw.domImages ?? []);
  set2("title", str(raw.documentTitle), "document");
  if (!out.title) {
    out.title = out.retailer;
    extraction.title = "document";
  }
  if (out.imageUrl) out.imageUrl = absoluteUrl(out.imageUrl, url2);
  const gallery = [];
  for (const u of [out.imageUrl, ...images]) {
    const a = u ? absoluteUrl(u, url2) : null;
    if (a && !gallery.includes(a)) gallery.push(a);
  }
  if (!out.imageUrl && gallery[0]) out.imageUrl = gallery[0];
  const d = {};
  const description = cleanText(p?.description) ?? cleanText(m["og:description"]) ?? cleanText(m["description"]);
  if (description) d.description = description;
  const crumbs = breadcrumbsFromLd(raw.ldJson);
  const category = cleanText(p?.category, 200) ?? categoryFrom(crumbs.length ? crumbs : raw.breadcrumbs ?? [], out.title);
  if (category) d.category = category;
  const sku = cleanText(p?.sku, 100) ?? cleanText(m["product:retailer_item_id"], 100);
  if (sku) d.sku = sku;
  const color = cleanText(p?.color, 100) ?? cleanText(m["product:color"], 100);
  if (color) d.color = color;
  const offers = p?.offers;
  const firstOffer = Array.isArray(offers) ? offers[0] : offers;
  const availability = availabilityOf(firstOffer?.availability) ?? availabilityOf(m["product:availability"] ?? m["og:availability"]);
  if (availability) d.availability = availability;
  if (p) {
    const { rating, reviewCount } = ratingOf(p);
    if (rating != null) d.rating = rating;
    if (reviewCount != null) d.reviewCount = reviewCount;
  }
  if (gallery.length) d.images = gallery.slice(0, 6);
  out.details = d;
  return out;
}

// icons/lurk-logo.webp
var lurk_logo_default = "data:image/webp;base64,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";

// src/wishlist-button.css
var wishlist_button_default = '.wishlist-button {\n  box-sizing: border-box;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  max-width: 100%;\n  padding: 5px 7px;\n  border: 1px solid #e8e4ee;\n  border-radius: 10px;\n  background: #fff;\n  color: #141414;\n  cursor: pointer;\n  box-shadow: 0 2px 6px #19142524;\n}\n.wishlist-button[hidden] { display: none; }\n.wishlist-button:hover { background: #faf8ff; }\n.wishlist-button:focus-visible { outline: 2px solid #754ffa; outline-offset: 2px; }\n.wishlist-button[aria-busy="true"] { cursor: pointer; }\n.lurk-logo {\n  display: block;\n  width: 23px;\n  height: 23px;\n  flex: none;\n}\n.wishlist-heart {\n  display: block;\n  width: 18px;\n  height: 18px;\n  flex: none;\n  fill: none;\n  stroke: currentColor;\n  stroke-width: 1.75;\n  stroke-linejoin: round;\n}\n.wishlist-button[data-saved] .wishlist-heart {\n  color: #754ffa;\n  fill: currentColor;\n}\n\n:host([data-retailer="alza"]) .wishlist-button {\n  background: #e7f2ff;\n  border-color: #0057a8;\n  color: #00437e;\n  min-height: 38px;\n}\n:host([data-retailer="alza"]) .wishlist-button:hover { background: #d3e8ff; }\n';

// src/wishlist-button.ts
var WISHLIST_BUTTON_WIDTH = 66;
var WISHLIST_BUTTON_HEIGHT = 38;
var wishlistButtonCss = wishlist_button_default;
function createWishlistButton(listingTitle = "") {
  const button2 = document.createElement("button");
  button2.type = "button";
  button2.className = "wishlist-button";
  button2.dataset.listingTitle = listingTitle;
  button2.style.width = `${WISHLIST_BUTTON_WIDTH}px`;
  button2.style.height = `${WISHLIST_BUTTON_HEIGHT}px`;
  button2.setAttribute("aria-haspopup", "dialog");
  const logo = document.createElement("img");
  logo.className = "lurk-logo";
  logo.alt = "";
  logo.draggable = false;
  logo.src = lurk_logo_default;
  const svgNs = "http://www.w3.org/2000/svg";
  const heart = document.createElementNS(svgNs, "svg");
  heart.classList.add("wishlist-heart");
  heart.setAttribute("viewBox", "0 0 24 24");
  heart.setAttribute("aria-hidden", "true");
  heart.setAttribute("focusable", "false");
  const path = document.createElementNS(svgNs, "path");
  path.setAttribute("d", "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z");
  heart.append(path);
  button2.append(logo, heart);
  paintWishlistButton(button2, false);
  return button2;
}
function paintWishlistButton(button2, saved, busy = false) {
  const label = saved ? "Saved to Lurk" : "Save to Lurk";
  button2.toggleAttribute("data-saved", saved);
  button2.setAttribute("aria-busy", String(busy));
  button2.setAttribute("aria-disabled", String(busy));
  button2.setAttribute("aria-label", button2.dataset.listingTitle ? `${label} \u2014 ${button2.dataset.listingTitle}` : label);
  button2.title = label;
}

// src/wishlist-message.ts
var savedKey = (key) => `wishlist:${key}`;

// src/marketplace.ts
var ITEM_PATH = /^\/marketplace\/item\/\d+\/?$/;
var CARD_SELECTOR = [
  'a[href*="/marketplace/item/"]',
  'a[href*="%2Fmarketplace%2Fitem%2F" i]',
  '[role="link"][data-href*="/marketplace/item/"]',
  '[role="link"][data-href*="%2Fmarketplace%2Fitem%2F" i]'
].join(",");
var DISPLAY_AMOUNT = String.raw`\d+(?:(?:[.,]\d+)|(?:[ \u00a0\u202f]\d{3}(?!\d)))*`;
var HUF_PRICE = new RegExp(
  String.raw`(?:(?:HUF|\bFt)\s*(${DISPLAY_AMOUNT})|(?<![\d.,])(${DISPLAY_AMOUNT})\s*(?:HUF|Ft)\b)`,
  "i"
);
function marketplace(url2) {
  return /(^|\.)facebook\.com$/i.test(url2.hostname) && url2.pathname.startsWith("/marketplace/");
}
function isMarketplaceGrid(url2 = new URL(location.href)) {
  return marketplace(url2) && !ITEM_PATH.test(url2.pathname) && !/^\/marketplace\/(?:you|create|inbox)(?:\/|$)/.test(url2.pathname);
}
function itemUrl(url2) {
  return marketplace(url2) && ITEM_PATH.test(url2.pathname) ? `${url2.origin}${url2.pathname.replace(/\/$/, "")}/` : null;
}
function marketplaceListingUrl(href, page) {
  if (!URL.canParse(href, page)) return null;
  const url2 = new URL(href, page);
  if (!/^https?:$/.test(url2.protocol) || !/(^|\.)facebook\.com$/i.test(url2.hostname)) return null;
  const destination = url2.pathname === "/l.php" ? url2.searchParams.get("u") : url2.href;
  if (!destination || !URL.canParse(destination, page)) return null;
  const listing = new URL(destination, page);
  if (!/^https?:$/.test(listing.protocol) || !itemUrl(listing)) return null;
  return itemUrl(new URL(listing.pathname, page));
}
function cardUrl(link) {
  return marketplaceListingUrl(link.getAttribute("href") ?? link.getAttribute("data-href") ?? "", location.href);
}
function hufPrice(text) {
  const match = HUF_PRICE.exec(text);
  return match ? parsePrice(match[1] ?? match[2]) : null;
}
function marketplaceItem(raw) {
  const url2 = itemUrl(new URL(raw.url));
  if (!url2) return null;
  const heading = document.querySelector('[role="dialog"] :is(h1,[role="heading"][aria-level="1"]), main h1, [role="main"] h1');
  const title = [heading?.textContent, raw.meta["og:title"], raw.h1].map((value) => value?.trim().replace(/\s*\|\s*Facebook(?: Marketplace)?$/i, "")).find((value) => value && !/^(?:Facebook|Marketplace|Log in|Sign in|Войдите на Facebook|Вход|Выполните вход)/i.test(value));
  if (!title) return null;
  const section = heading?.closest('[role="dialog"], main, [role="main"]');
  const price = hufPrice(raw.meta["og:description"] ?? "") ?? hufPrice(section?.textContent ?? "");
  const actions = [...document.querySelectorAll('button, [role="button"], a[href]')];
  const purchaseButton = actions.reverse().find((action) => /^(?:message seller|send message|view on jófogás|üzenet küldése|üzenet az eladónak|написать продавцу)$/i.test(
    (action.getAttribute("aria-label") || action.textContent || "").trim().replace(/\s+/g, " ")
  ) && action.getClientRects().length > 0) ?? null;
  return {
    ...listingProduct(url2, title, raw.meta["og:image"] ?? raw.domImages?.[0], price),
    purchaseButton,
    abovePurchase: true
  };
}
function listingProduct(url2, title, image, price) {
  const product = parseProduct({
    url: url2,
    canonical: url2,
    documentTitle: title,
    h1: title,
    ldJson: [],
    meta: price == null ? {} : { "price": String(price), "priceCurrency": "HUF" },
    domImages: image ? [image] : []
  }, canonicalizeUrl);
  return { product, purchaseButton: null, signature: url2 };
}
function cardProduct(link) {
  const url2 = cardUrl(link);
  if (!url2) return null;
  const image = link.querySelector("img");
  const label = link.getAttribute("aria-label") ?? "";
  const lines = (link.innerText || link.textContent || "").split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const labeledTitle = label.split(/,\s*(?=(?:HUF\s*\d|\d[\d\s.,]*(?:HUF|Ft)\b))/i)[0];
  const title = labeledTitle !== label ? labeledTitle.trim() : lines.find((line) => hufPrice(line) == null && !/^(?:free|бесплатно|ingyenes)$/i.test(line)) || label.trim() || image?.alt.trim();
  const src = image?.currentSrc || image?.getAttribute("src");
  const imageUrl = src ? absoluteUrl(src, url2) : null;
  return listingProduct(url2, title || "Marketplace listing", imageUrl ?? void 0, hufPrice(label) ?? hufPrice(lines.join(" ")));
}
function cardContainer(link) {
  let container = link.parentElement;
  while (container && container !== document.body && (container.matches('a, button, [role="link"]') || ["contents", "inline"].includes(getComputedStyle(container).display))) {
    container = container.parentElement;
  }
  return container;
}
var MarketplaceGrid = class {
  constructor(select, source = { selector: CARD_SELECTOR, url: cardUrl, product: cardProduct }) {
    this.select = select;
    this.source = source;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      for (const card of this.cards.values()) {
        const change = changes[card.key];
        if (change) this.paint(card, typeof change.newValue === "string");
      }
    });
  }
  cards = /* @__PURE__ */ new Map();
  containers = /* @__PURE__ */ new Map();
  resize = new ResizeObserver(() => this.placeCards());
  sheet;
  scan(active = isMarketplaceGrid()) {
    const links = active ? [...document.querySelectorAll(this.source.selector)] : [];
    const loaded = /* @__PURE__ */ new Map();
    for (const link of links) {
      const url2 = this.source.url(link);
      if (!url2) continue;
      const wrapper = link.parentElement?.closest(this.source.selector);
      if (!wrapper || this.source.url(wrapper) !== url2) loaded.set(link, url2);
    }
    for (const [link, card] of this.cards) {
      const url2 = loaded.get(link);
      if (!url2 || card.key !== savedKey(canonicalizeUrl(url2)) || card.container !== cardContainer(link)) {
        this.remove(link);
      } else if (card.host.parentElement !== card.container) {
        card.container.append(card.host);
      }
    }
    for (const link of loaded.keys()) {
      if (!this.cards.has(link)) this.add(link);
    }
    this.placeCards();
  }
  paint(card, saved) {
    paintWishlistButton(card.button, saved, card.button.getAttribute("aria-busy") === "true");
  }
  add(link) {
    const page = this.source.product(link);
    const container = cardContainer(link);
    if (!page || !container) return;
    if (!this.sheet) {
      this.sheet = new CSSStyleSheet();
      this.sheet.replaceSync(wishlistButtonCss);
    }
    const host = document.createElement("lurk-marketplace-save");
    for (const [key2, value] of Object.entries({
      all: "initial",
      position: "absolute",
      display: "block",
      "z-index": "1",
      transform: "translateX(-100%)"
    })) host.style.setProperty(key2, value, "important");
    const root = host.attachShadow({ mode: "closed" });
    root.adoptedStyleSheets = [this.sheet];
    const button2 = createWishlistButton(page.product.title);
    button2.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!event.isTrusted) return;
      const updated = this.source.product(link);
      if (updated) this.select(updated, button2, button2.hasAttribute("data-saved"));
    });
    root.append(button2);
    const key = savedKey(page.product.canonicalUrl);
    const card = { container, host, button: button2, key };
    this.cards.set(link, card);
    this.attachContainer(container);
    container.append(host);
    this.resize.observe(link);
    this.place(link, card);
    void chrome.storage.local.get(key).then((values) => {
      if (this.cards.get(link) === card) this.paint(card, typeof values[key] === "string");
    }).catch(() => void 0);
  }
  remove(link) {
    const card = this.cards.get(link);
    if (!card) return;
    card.host.remove();
    this.cards.delete(link);
    this.resize.unobserve(link);
    const owner = this.containers.get(card.container);
    if (!owner || --owner.count) return;
    this.containers.delete(card.container);
    this.resize.unobserve(card.container);
    const style = card.container.style;
    if (owner.originalPosition && style.getPropertyValue("position") === "relative" && style.getPropertyPriority("position") === "important") {
      style.setProperty("position", owner.originalPosition.value, owner.originalPosition.priority);
    }
  }
  attachContainer(container) {
    const owner = this.containers.get(container);
    if (owner) {
      owner.count++;
      return;
    }
    const state = { count: 1 };
    if (container !== document.body && getComputedStyle(container).position === "static") {
      state.originalPosition = {
        value: container.style.getPropertyValue("position"),
        priority: container.style.getPropertyPriority("position")
      };
      container.style.setProperty("position", "relative", "important");
    }
    this.containers.set(container, state);
    this.resize.observe(container);
  }
  placeCards() {
    for (const [link, card] of this.cards) this.place(link, card);
  }
  place(link, { container, host }) {
    const linkBox = link.getBoundingClientRect();
    const mediaBox = linkBox.width && linkBox.height ? null : link.querySelector("img, video")?.getBoundingClientRect();
    const box = mediaBox?.width && mediaBox.height ? mediaBox : linkBox;
    const parent = container.getBoundingClientRect();
    const atDocumentRoot = container === document.body && getComputedStyle(container).position === "static";
    const top = atDocumentRoot ? box.top + window.scrollY : box.top - parent.top + container.scrollTop - container.clientTop;
    const rightEdge = atDocumentRoot ? box.right + window.scrollX : box.right - parent.left + container.scrollLeft - container.clientLeft;
    host.style.setProperty("visibility", box.width && box.height ? "visible" : "hidden", "important");
    host.style.setProperty("top", `${top + 8}px`, "important");
    host.style.setProperty("left", `${rightEdge - 8}px`, "important");
    host.style.setProperty("max-width", `${Math.max(0, box.width - 16)}px`, "important");
  }
};

// src/page-extract.ts
function collectPageData() {
  const ldJson = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(
    (s) => s.textContent ?? ""
  );
  const meta3 = {};
  document.querySelectorAll("meta[property], meta[name], meta[itemprop]").forEach((m) => {
    const k = m.getAttribute("property") || m.getAttribute("name") || m.getAttribute("itemprop");
    const v = m.getAttribute("content");
    if (k && v && !(k in meta3)) meta3[k] = v;
  });
  const canonicalEl = document.querySelector('link[rel="canonical"]');
  const abs = (u) => {
    if (!u || u.startsWith("data:") || u.startsWith("blob:")) return null;
    try {
      const href = new URL(u.trim(), location.href).href;
      return /^https?:/.test(href) ? href : null;
    } catch {
      return null;
    }
  };
  const fromSrcset = (s) => {
    if (!s) return null;
    const parts = s.split(",").map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
    return parts[parts.length - 1] ?? null;
  };
  const imgUrl = (img) => abs(
    img.currentSrc || img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original") || fromSrcset(img.getAttribute("data-srcset") || img.getAttribute("srcset")) || img.getAttribute("src")
  );
  const images = [];
  const push = (u) => {
    if (u && !images.includes(u) && !/\.svg(\?|$)/i.test(u) && !/(logo|sprite|icon|placeholder|blank)\b/i.test(u)) images.push(u);
  };
  push(abs(document.querySelector('link[rel="image_src"]')?.getAttribute("href")));
  document.querySelectorAll('img[itemprop="image"]').forEach((i) => push(imgUrl(i)));
  Array.from(document.images).map((img) => {
    const r = img.getBoundingClientRect();
    return { img, area: r.width * r.height, top: r.top + window.scrollY };
  }).filter((x) => x.area >= 150 * 150 && x.top < 2e3).sort((a, b) => b.area - a.area).slice(0, 4).forEach((x) => push(imgUrl(x.img)));
  const crumbEls = document.querySelectorAll(
    '[itemtype*="BreadcrumbList"] [itemprop="name"], nav[aria-label*="readcrumb" i] li, ol.breadcrumb li, .breadcrumb li, .breadcrumbs li, .breadcrumbs a'
  );
  const breadcrumbs = [];
  crumbEls.forEach((el) => {
    const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (t && t.length <= 80 && !breadcrumbs.includes(t)) breadcrumbs.push(t);
  });
  const h1 = pageHeading();
  return {
    url: location.href,
    canonical: canonicalEl ? canonicalEl.getAttribute("href") : null,
    documentTitle: document.title,
    ldJson,
    meta: meta3,
    h1,
    domImages: images.slice(0, 6),
    breadcrumbs: breadcrumbs.slice(0, 8)
  };
}

// The product's own heading. Amazon puts a hidden screen-reader <h1> ("Product summary presents key
// product information. Keyboard shortcut ...") before the real title, so the first <h1> is not enough.
var A11Y_HEADING = /keyboard shortcut|product summary presents|skip to main content|^(?:main content|results)$/i;
function hiddenEl(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (/(?:^|\s|-)(?:offscreen|sr-only|visually-hidden|screen-reader)/i.test(n.className?.toString?.() ?? "")) return true;
    if (n.getAttribute?.("aria-hidden") === "true") return true;
  }
  const r = el.getBoundingClientRect();
  return r.width < 2 || r.height < 2;
}
function pageHeading() {
  const text = (el) => el?.textContent?.replace(/\s+/g, " ").trim() || "";
  const own = text(document.querySelector('#productTitle, #title #productTitle, [data-testid="product-title"], [itemprop="name"] h1'));
  if (own && !A11Y_HEADING.test(own)) return own;
  const h1s = Array.from(document.querySelectorAll("h1"));
  const good = h1s.find((el) => text(el) && !A11Y_HEADING.test(text(el)) && !hiddenEl(el)) ?? h1s.find((el) => text(el) && !A11Y_HEADING.test(text(el)));
  return good ? text(good) : null;
}

// src/shop.ts
var shopPaths = [
  [/(^|\.)zara\.com$/i, /-p\d+\.html$/i],
  [/(^|\.)temu\.com$/i, /(?:-g-|\/g-?)\d+\.html$/i],
  [/(^|\.)alza\.(?:hu|cz|sk|de|at|co\.uk|com)$/i, /-d\d+\.(?:htm|html)$/i],
  [/(^|\.)aliexpress\.(?:com|us)$/i, /\/item\/(?:[^/]+\/)?\d+\.html$/i]
];
function retailerKind(url2) {
  if (/(^|\.)amazon\.(?:com|de|co\.uk|fr|it|es|nl|pl|se|com\.be|ca|com\.au|co\.jp|in)$/i.test(url2.hostname)) return "amazon";
  if (shopPaths[0][0].test(url2.hostname)) return "zara";
  if (shopPaths[1][0].test(url2.hostname)) return "temu";
  if (shopPaths[2][0].test(url2.hostname)) return "alza";
  return null;
}
function retailerProductPath(url2, path) {
  return path.test(url2.pathname) || retailerKind(url2) === "temu" && /\/goods\.html$/i.test(url2.pathname) && /^\d+$/.test(url2.searchParams.get("goods_id") ?? "");
}
var genericPath = /\/(?:products?|dp|p|item|termek|produkt|producto|produit)\/[^/]+\/?$/i;
function isShopProductUrl(url2) {
  const rule = shopPaths.find(([domain2]) => domain2.test(url2.hostname));
  return rule ? retailerProductPath(url2, rule[1]) : genericPath.test(url2.pathname) || retailerKind(url2) === "amazon" && /\/(?:dp|gp\/product)\/[a-z0-9]{10}(?:\/|$)/i.test(url2.pathname);
}
function isNamedShopProduct(url2) {
  return shopPaths.some(([domain2, path]) => domain2.test(url2.hostname) && retailerProductPath(url2, path));
}
function parseShopProduct(raw) {
  const product = parseProduct(raw, canonicalizeUrl);
  return verifiedCurrency(product);
}
function verifiedCurrency(product) {
  const currency = product.currency?.trim().toUpperCase();
  if (currency && /^[A-Z]{3}$/.test(currency)) product.currency = currency;
  else {
    product.currency = null;
    product.price = null;
    delete product.observedPrice;
    delete product.extraction.price;
    delete product.extraction.currency;
  }
  return product;
}
var cardSelector = '[data-product-card], [itemtype$="/Product"], [class*="product-card" i], li';
var shoppingCardLinks = 'a[href]:has(img), [data-product-card] a[href], [itemtype$="/Product"] a[itemprop="url"]';
function shopCardUrl(link) {
  if (link.closest('header, nav, footer, [role="navigation"], [hidden], [inert]')) return null;
  const href = link.getAttribute("href");
  if (!href || !URL.canParse(href, location.href)) return null;
  const url2 = new URL(href, location.href);
  if (url2.origin !== location.origin || !isShopProductUrl(url2) || canonicalizeUrl(url2.href) === canonicalizeUrl(location.href)) return null;
  if (!isNamedShopProduct(url2) && !link.querySelector("img") && !link.closest(cardSelector)) return null;
  return canonicalizeUrl(url2.href);
}
function shopCard(link) {
  const url2 = shopCardUrl(link);
  if (!url2) return null;
  const candidate = link.closest(cardSelector);
  const scope = candidate && [...candidate.querySelectorAll("a[href]")].every((other) => !shopCardUrl(other) || shopCardUrl(other) === url2) ? candidate : link;
  const image = scope.querySelector("img");
  const title = [
    scope.querySelector('[itemprop="name"], h2, h3, [data-product-title]')?.textContent,
    link.getAttribute("aria-label"),
    link.getAttribute("title"),
    image?.alt
  ].find((value) => value?.trim())?.trim();
  if (!title) return null;
  const price = scope.querySelector('[itemprop="price"][content]');
  const currency = scope.querySelector('[itemprop="priceCurrency"][content]');
  const product = parseShopProduct({
    url: url2,
    canonical: url2,
    documentTitle: title,
    h1: title,
    ldJson: [],
    meta: { price: price?.getAttribute("content") ?? "", priceCurrency: currency?.getAttribute("content") ?? "" },
    domImages: [image?.currentSrc || image?.getAttribute("src") || ""].filter(Boolean)
  });
  return { product, purchaseButton: null, signature: url2 };
}
var shopCards = { selector: shoppingCardLinks, url: shopCardUrl, product: shopCard };

// src/product-page.ts
var purchaseSelector = [
  "#add-to-cart-button",
  'button[name="add"]',
  'button[name="add-to-cart"]',
  'button[data-testid*="add-to-cart" i]',
  'button[data-test*="add-to-cart" i]',
  ".single_add_to_cart_button",
  'form[action$="/cart/add"] :is(button[type="submit"], input[type="submit"])'
].join(",");
var purchaseLabel = /^(?:add to (?:cart|bag|basket)|kosárba(?: teszem)?|bevásárlókosárba|hozzáadás a kosárhoz|do košíku|vložiť do košíka|in den warenkorb|ajouter au panier|añadir al carrito|agregar al carrito|aggiungi al carrello|dodaj do koszyka|voeg toe aan winkelwagen|добавить в корзину|в корзину)(?:\s*[.!])?$/iu;
var secondary = 'header, footer, nav, aside, dialog, [role="dialog"], [hidden], [inert], [aria-hidden="true"], [data-product-card], [data-recommendations], [class*="product-card" i], [class*="related-product" i], [class*="recommendation" i]';
var retailerActions = {
  amazon: "#add-to-cart-button, #add-to-cart-button-ubb",
  alza: '#blocke #btnBuy, #btnBuy, .buyBox .btnx, .buy-box [data-testid*="cart" i]',
  temu: '[data-testid*="addtocart" i], [data-testid*="add-to-cart" i]',
  zara: '.product-detail-cart-buttons__add-to-cart-button, [data-qa-action="add-to-cart"], [data-qa-id="product-detail-add-to-cart"]'
};
function findPurchaseButton(url2) {
  const retailer = retailerKind(url2);
  const localSelector = retailer ? retailerActions[retailer] : null;
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";
  const specific = localSelector && [...document.querySelectorAll(localSelector)].find(visible);
  if (specific) return retailer === "amazon" ? specific.closest(".a-button") ?? specific : specific;
  const candidates = [...document.querySelectorAll('button, input[type="submit"], [role="button"], a[href]')].filter((element2) => {
    const label = (element2.getAttribute("aria-label") || (element2 instanceof HTMLInputElement ? element2.value : element2.textContent) || "").replace(/\s+/g, " ").trim();
    const zaraAdd = /(^|\.)zara\.com$/i.test(url2.hostname) && isNamedShopProduct(url2) && /^(?:add|hozzáadás|añadir|in den warenkorb)$/i.test(label);
    return (element2.matches(purchaseSelector) || purchaseLabel.test(label) || zaraAdd) && !element2.closest(secondary) && visible(element2);
  });
  const [first, second] = candidates;
  if (!first) return null;
  if (!second) return first;
  const explicit = candidates.filter((element2) => element2.matches(purchaseSelector));
  if (explicit.length === 1) return explicit[0];
  if (!isNamedShopProduct(url2)) return null;
  const primary = candidates.find((candidate) => candidate.closest('main, [role="main"], [itemtype$="/Product"]') && !candidate.closest('[class*="sticky" i], [class*="floating" i]'));
  return primary ?? candidates[0];
}
function detectProduct() {
  const raw = collectPageData();
  const listing = marketplaceItem(raw);
  if (listing) return listing;
  const url2 = new URL(raw.url);
  if (/\/(?:cart|checkout|basket|search)(?:\/|$)/i.test(url2.pathname)) return null;
  const schema = findJsonLdProduct(raw.ldJson);
  const meta3 = raw.meta;
  const type = meta3["og:type"]?.toLowerCase();
  const productMeta = type === "product" || type?.startsWith("product.") || meta3["product:price:amount"] || document.querySelector('[itemscope][itemtype$="/Product"]');
  const purchaseButton = findPurchaseButton(url2);
  const productPath = isShopProductUrl(url2);
  const retailer = retailerKind(url2);
  const namedTitle = retailer && isNamedShopProduct(url2) && (document.querySelector('[data-qa-id="product-detail-info-name"], .product-detail-info__header-name, [data-testid="product-title"]')?.textContent?.trim() || raw.h1 || meta3["og:title"] || (raw.domImages?.length && raw.documentTitle && !/captcha|access denied|security verification|just a moment/i.test(raw.documentTitle) ? raw.documentTitle : ""));
  if (!schema && !productMeta && !namedTitle && !(purchaseButton && raw.h1 && (productPath || raw.domImages?.length && raw.canonical))) return null;
  const product = parseShopProduct(namedTitle ? { ...raw, h1: namedTitle } : raw);
  if (product.extraction.title === "document") return null;
  if (new URL(product.canonicalUrl).origin !== url2.origin) product.canonicalUrl = canonicalizeUrl(raw.url);
  return {
    product,
    purchaseButton,
    abovePurchase: !!purchaseButton || !!namedTitle,
    retailer,
    signature: JSON.stringify([raw.canonical, raw.h1, product.title, product.details.sku])
  };
}

// src/wishlist.css
var wishlist_default = ":host {\n  color-scheme: light;\n}\n.listing-button-label { font: 600 13px/1.2 system-ui, sans-serif; white-space: nowrap; }\n*, *::before, *::after { box-sizing: border-box; }\nbutton, textarea, a { font: inherit; }\nbutton {\n  color: inherit;\n  cursor: pointer;\n  transition: background-color 140ms ease, border-color 140ms ease;\n}\nbutton:focus-visible, textarea:focus-visible, a:focus-visible {\n  outline: 2px solid #70553f;\n  outline-offset: 3px;\n}\n.panel {\n  position: fixed;\n  inset: auto;\n  margin: 0;\n  width: min(360px, calc(100vw - 24px));\n  max-width: none;\n  max-height: calc(100dvh - 24px);\n  overflow: auto;\n  padding: 18px;\n  border: 1px solid #e4d8ca;\n  border-radius: 16px;\n  background: #fffcf8;\n  color: #302923;\n  color-scheme: light;\n  font: 14px/1.45 system-ui, sans-serif;\n  box-shadow: 0 12px 36px #35221326;\n}\n.panel:popover-open { animation: appear 150ms ease-out; }\n@keyframes appear { from { opacity: 0; transform: translateY(3px); } }\n@media (prefers-reduced-motion: reduce) {\n  *, *::before, *::after { animation: none !important; transition: none !important; }\n}\n.top, .preview, .actions { display: flex; align-items: center; gap: 10px; }\n.top { justify-content: space-between; margin-bottom: 12px; }\n.heading { margin: 0; font-size: 16px; font-weight: 670; }\n.close {\n  flex: none;\n  width: 30px;\n  height: 30px;\n  padding: 0;\n  border: 0;\n  border-radius: 8px;\n  background: transparent;\n  font-size: 22px;\n  line-height: 1;\n}\n.close:hover { background: #f0e6db; }\n.preview { margin-bottom: 14px; }\n.photo {\n  display: grid;\n  place-items: center;\n  flex: 0 0 64px;\n  width: 64px;\n  height: 64px;\n  overflow: hidden;\n  border-radius: 10px;\n  background: #f1e8dd;\n  color: #715942;\n}\n.photo img { display: block; width: 100%; height: 100%; object-fit: contain; }\n.title {\n  display: -webkit-box;\n  overflow: hidden;\n  overflow-wrap: anywhere;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: 2;\n  margin: 0 0 2px;\n  font-weight: 640;\n}\n.price, .optional, .status { color: #68594c; font-size: 12px; }\n.price { margin: 0; }\nlabel { display: block; margin-bottom: 5px; font-weight: 600; }\n.optional { font-weight: 400; }\ntextarea {\n  display: block;\n  width: 100%;\n  min-height: 96px;\n  padding: 9px;\n  resize: vertical;\n  border: 1px solid #d5c9bc;\n  border-radius: 9px;\n  background: #fff;\n  color: #302923;\n}\ntextarea::placeholder { color: #706357; }\n.actions { flex-wrap: wrap; margin-top: 12px; }\n.primary, .remove, .retry, .signin { padding: 7px 10px; border-radius: 8px; font-size: 12px; font-weight: 600; }\n.primary, .retry, .signin { border: 1px solid #48372b; background: #48372b; color: #fffaf3; }\n.primary:hover, .retry:hover, .signin:hover { background: #604937; }\n.primary:disabled { opacity: .65; cursor: default; }\n.remove { border: 1px solid transparent; background: transparent; color: #82513f; }\n.remove:hover { background: #faede7; }\n.remove:disabled { opacity: .65; cursor: default; }\n.status { margin: 0; }\n.status:not(:empty) { margin-top: 10px; }\n.status[data-error] { color: #8d3526; }\n.retry, .signin { display: inline-block; margin-top: 8px; }\n[hidden] { display: none !important; }\n";

// src/wishlist-view.ts
var GAP = 8;
var EDGE = 12;
var BOOKMARK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12v16l-6-4-6 4z"/></svg>';
function element(tag, className = "", text = "") {
  const node2 = document.createElement(tag);
  node2.className = className;
  node2.textContent = text;
  return node2;
}
function button(className, text) {
  const node2 = element("button", className, text);
  node2.type = "button";
  return node2;
}
function bookmark() {
  const icon = element("span");
  icon.innerHTML = BOOKMARK;
  return icon;
}
function priceLabel(product) {
  const price = product.observedPrice ?? product.price;
  if (price == null) return "Price unavailable";
  if (!product.currency) return new Intl.NumberFormat().format(price);
  try {
    return new Intl.NumberFormat(void 0, { style: "currency", currency: product.currency }).format(price);
  } catch {
    return `${price} ${product.currency}`;
  }
}
var WishlistView = class {
  host = document.createElement("lurk-wishlist");
  shadow = this.host.attachShadow({ mode: "closed" });
  trigger = createWishlistButton();
  panel = element("section", "panel");
  note = element("textarea");
  saveNote = button("primary", "Save note");
  remove = button("remove", "Remove");
  retry = button("retry", "Try again");
  signIn = element("a", "signin", "Open Lurk");
  close = button("close", "\xD7");
  // Small header link: the website, signed in to this extension's wishlist.
  openList = button("open-list", "Open wishlist \u2197");
  title = element("p", "title");
  photo = element("div", "photo");
  price = element("p", "price");
  heading = element("h2", "heading", "Wishlist");
  status = element("p", "status");
  editor = element("div");
  images = "";
  anchor = null;
  cardButton = null;
  inline = false;
  triggerText = element("span", "listing-button-label", "Save to wishlist");
  observer = new ResizeObserver(() => this.reposition());
  frame = 0;
  constructor() {
    this.host.setAttribute("data-lurk-wishlist", "");
    for (const [key, value] of Object.entries({
      all: "initial",
      position: "fixed",
      display: "block",
      width: `${WISHLIST_BUTTON_WIDTH}px`,
      height: `${WISHLIST_BUTTON_HEIGHT}px`,
      "z-index": "2147483646",
      inset: "auto",
      visibility: "hidden"
    })) this.host.style.setProperty(key, value, "important");
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${wishlist_default}
${wishlistButtonCss}
.open-list { margin-left: auto; padding: 6px 8px; border: 0; border-radius: 8px; background: transparent; color: #68594c; font-size: 12px; font-weight: 600; cursor: pointer; }
.open-list:hover { background: #f0e6db; color: #48372b; }`);
    this.shadow.adoptedStyleSheets = [sheet];
    this.trigger.setAttribute("aria-controls", "wishlist-panel");
    this.trigger.setAttribute("aria-expanded", "false");
    this.triggerText.hidden = true;
    this.trigger.insertBefore(this.triggerText, this.trigger.lastChild);
    this.panel.id = "wishlist-panel";
    this.panel.setAttribute("popover", "manual");
    this.panel.setAttribute("role", "dialog");
    this.panel.setAttribute("aria-labelledby", "wishlist-heading");
    this.heading.id = "wishlist-heading";
    this.close.setAttribute("aria-label", "Close wishlist");
    this.close.addEventListener("click", () => this.dismiss(true));
    this.status.setAttribute("role", "status");
    this.status.setAttribute("aria-live", "polite");
    this.signIn.href = API;
    this.signIn.target = "_blank";
    this.signIn.rel = "noopener noreferrer";
    const label = element("label", "", "What made you want this? ");
    label.htmlFor = this.note.id = "wishlist-note";
    label.append(element("span", "optional", "(optional)"));
    this.note.placeholder = "A birthday gift, something I need, or just something I love...";
    this.note.maxLength = 1e3;
    this.note.rows = 2;
    const actions = element("div", "actions");
    actions.append(this.saveNote, this.remove);
    this.editor.append(label, this.note, actions);
    const top = element("div", "top");
    this.openList.addEventListener("click", () => void chrome.runtime.sendMessage({ type: "lurk:open-wishlist" }).catch(() => undefined));
    top.append(this.heading, this.openList, this.close);
    const preview = element("div", "preview");
    const info = element("div");
    info.append(this.title, this.price);
    preview.append(this.photo, info);
    this.panel.append(top, preview, this.editor, this.status, this.retry, this.signIn);
    this.shadow.append(this.trigger, this.panel);
    this.shadow.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape" && this.open) {
        event.preventDefault();
        this.dismiss(true);
      }
    });
    this.shadow.addEventListener("keyup", (event) => event.stopPropagation());
    this.shadow.addEventListener("click", (event) => event.stopPropagation());
    document.addEventListener("pointerdown", (event) => {
      if (this.open && !event.composedPath().includes(this.host)) this.dismiss();
    }, true);
    document.addEventListener("focusin", (event) => {
      if (this.open && !event.composedPath().includes(this.host)) this.dismiss();
    }, true);
    window.addEventListener("resize", () => this.reposition());
    window.addEventListener("scroll", () => this.reposition(), { capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", () => this.reposition());
  }
  get open() {
    return this.panel.matches(":popover-open");
  }
  show() {
    if (this.open) return;
    this.panel.showPopover();
    (this.cardButton ?? this.trigger).setAttribute("aria-expanded", "true");
    this.placePanel();
    this.close.focus({ preventScroll: true });
  }
  dismiss(restoreFocus = false) {
    if (!this.open) return;
    this.panel.hidePopover();
    (this.cardButton ?? this.trigger).setAttribute("aria-expanded", "false");
    if (restoreFocus) (this.cardButton ?? this.trigger).focus({ preventScroll: true });
  }
  triggerState(saved, busy) {
    paintWishlistButton(this.cardButton ?? this.trigger, saved, busy);
  }
  panelState(state) {
    this.heading.textContent = state.saved ? "Saved to wishlist" : "Wishlist";
    const active = this.shadow.activeElement;
    if (this.open && (active === this.retry && !state.retry || active === this.signIn && !state.signIn || active && this.editor.contains(active) && (!state.saved && !state.pending || state.busy && (active === this.saveNote || active === this.remove)))) {
      this.close.focus({ preventScroll: true });
    }
    this.editor.hidden = !state.saved && !state.pending;
    this.note.readOnly = !!state.busy && !state.pending;
    this.saveNote.disabled = !!state.busy || !state.saved;
    this.remove.disabled = !!state.busy;
    this.remove.hidden = !state.saved;
    this.status.textContent = state.status ?? "";
    this.status.toggleAttribute("data-error", !!state.error);
    this.retry.hidden = !state.retry;
    this.signIn.hidden = !state.signIn;
    this.reposition();
  }
  setProduct(product) {
    this.title.textContent = product.title;
    this.price.textContent = priceLabel(product);
    const images = [...new Set([product.imageUrl, ...product.details.images ?? []].filter(Boolean))];
    const signature = JSON.stringify(images);
    if (signature === this.images) return;
    this.images = signature;
    const show = (index) => {
      if (signature !== this.images) return;
      if (!images[index]) {
        this.photo.replaceChildren(bookmark());
        return;
      }
      const image = element("img");
      image.alt = "";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", () => show(index + 1), { once: true });
      image.src = images[index];
      this.photo.replaceChildren(image);
    };
    show(0);
  }
  mount(anchor2, abovePurchase = false, retailer) {
    this.host.dataset.retailer = retailer ?? "";
    if (!anchor2 && this.inline && this.host.isConnected) return;
    let slot = abovePurchase ? anchor2 : null;
    while (slot?.parentElement && slot.parentElement !== document.body) {
      const parent = slot.parentElement;
      const style = getComputedStyle(parent);
      const row = style.display.includes("flex") && !style.flexDirection.startsWith("column");
      if (!row && !["inline", "contents"].includes(style.display) && !parent.matches('button, a, [role="button"]')) break;
      slot = parent;
    }
    this.inline = !!slot?.parentElement;
    this.triggerText.hidden = !abovePurchase;
    this.trigger.style.width = this.inline ? "100%" : abovePurchase ? "176px" : `${WISHLIST_BUTTON_WIDTH}px`;
    this.host.style.setProperty("position", this.inline ? "static" : "fixed", "important");
    this.host.style.setProperty("width", this.inline ? "auto" : abovePurchase ? "176px" : `${WISHLIST_BUTTON_WIDTH}px`, "important");
    this.host.style.setProperty("margin-bottom", this.inline ? "8px" : "0", "important");
    if (slot?.parentElement) {
      this.host.style.setProperty("visibility", "visible", "important");
      if (this.host.nextElementSibling !== slot) slot.before(this.host);
    } else if (this.host.parentElement !== document.body) {
      document.body.append(this.host);
    }
    if (anchor2 !== this.anchor) {
      this.observer.disconnect();
      this.anchor = anchor2;
      if (anchor2) {
        this.observer.observe(anchor2);
        if (anchor2.parentElement) this.observer.observe(anchor2.parentElement);
      }
    }
    this.reposition();
  }
  mountForCard(button2) {
    this.cardButton = button2;
    this.trigger.hidden = true;
    this.host.style.setProperty("visibility", "visible", "important");
    this.mount(button2);
  }
  unmount() {
    this.dismiss();
    this.observer.disconnect();
    this.anchor = null;
    this.inline = false;
    if (this.cardButton) paintWishlistButton(this.cardButton, this.cardButton.hasAttribute("data-saved"));
    this.cardButton = null;
    this.trigger.hidden = false;
    this.host.remove();
  }
  reposition() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.host.isConnected) this.place();
    });
  }
  place() {
    if (this.cardButton || this.inline) {
      if (this.open && (!this.cardButton || this.cardButton.isConnected)) this.placePanel();
      else if (this.open) this.dismiss();
      return;
    }
    this.host.toggleAttribute("data-floating", true);
    this.host.style.setProperty("visibility", "visible", "important");
    this.host.style.setProperty("left", "auto", "important");
    this.host.style.setProperty("top", "auto", "important");
    this.host.style.setProperty("right", `${EDGE}px`, "important");
    this.host.style.setProperty("bottom", `${EDGE}px`, "important");
    if (this.open) this.placePanel();
  }
  placePanel() {
    const anchor2 = (this.cardButton ?? this.trigger).getBoundingClientRect();
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    const { offsetWidth, offsetHeight } = this.panel;
    const left = Math.max(EDGE, Math.min(anchor2.left, width - offsetWidth - EDGE));
    const top = anchor2.bottom + GAP + offsetHeight <= height - EDGE ? anchor2.bottom + GAP : Math.max(EDGE, anchor2.top - offsetHeight - GAP);
    this.panel.style.left = `${left}px`;
    this.panel.style.top = `${top}px`;
  }
};

// src/content.ts
var contentGlobal = globalThis;
// On Lurk's own website: no save buttons; sign the website in to this extension's account instead.
if (location.origin === __LURK_WEB__) connectWebsite();
else if (!contentGlobal.lurkWishlistMounted) {
  contentGlobal.lurkWishlistMounted = true;
  start();
}
// The website asks which account this extension uses ("lurk:hello" → "lurk:account", an id, not a secret) and,
// when it isn't signed in to that one, for a one-time code ("lurk:request-handoff"); never the token.
function connectWebsite() {
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== __LURK_WEB__) return;
    if (event.data?.type === "lurk:hello") {
      chrome.runtime.sendMessage({ type: "lurk:account" }).then((r) => {
        window.postMessage({ type: "lurk:account", userId: typeof r?.userId === "string" ? r.userId : null }, __LURK_WEB__);
      }).catch(() => undefined);
      return;
    }
    if (event.data?.type !== "lurk:request-handoff") return;
    chrome.runtime.sendMessage({ type: "lurk:handoff" }).then((r) => {
      // code null = installed, but nothing saved yet (no account until the first Save).
      window.postMessage({ type: "lurk:handoff", code: typeof r?.code === "string" ? r.code : null }, __LURK_WEB__);
    }).catch(() => undefined);
  });
  window.postMessage({ type: "lurk:extension-ready" }, __LURK_WEB__);
}
function start() {
  const view = new WishlistView();
  let grid;
  let shoppingGrid;
  let current = null;
  let previous = null;
  let locationKey = canonicalizeUrl(location.href);
  let frame = 0;
  function navigate() {
    const next = canonicalizeUrl(location.href);
    if (next === locationKey) return;
    locationKey = next;
    previous = current?.fromCard ? null : current ?? previous;
    current = null;
    view.unmount();
  }
  function selectCard(page, button2, saved) {
    if (current?.busy) return;
    if (view.open) view.dismiss();
    current = { ...page, saved, item: null, busy: false, retry: "save", fromCard: true };
    view.mountForCard(button2);
    void act(saved ? "open" : "save");
  }
  function scan() {
    navigate();
    if (isMarketplaceGrid()) {
      shoppingGrid?.scan(false);
      grid ??= new MarketplaceGrid(selectCard);
      grid.scan();
      return;
    }
    grid?.scan();
    const page = detectProduct();
    if (!page && current && !current.fromCard && view.host.isConnected) return;
    if (!page || previous?.signature === page.signature && previous.purchaseButton === page.purchaseButton) {
      shoppingGrid ??= new MarketplaceGrid(selectCard, shopCards);
      shoppingGrid.scan(true);
      if (!current?.fromCard) {
        current = null;
        view.unmount();
      }
      return;
    }
    if (current?.fromCard && view.open) return;
    shoppingGrid?.scan(false);
    if (current?.fromCard) {
      view.unmount();
      current = null;
    }
    previous = null;
    if (current?.product.canonicalUrl === page.product.canonicalUrl) {
      const existing = current.purchaseButton;
      if (existing?.isConnected && existing.getClientRects().length && getComputedStyle(existing).visibility === "visible") {
        page.purchaseButton = existing;
      }
      Object.assign(current, page);
      if (view.open) view.setProduct(current.product);
    } else {
      view.dismiss();
      const session = { ...page, saved: false, item: null, busy: false, retry: "save" };
      current = session;
      view.triggerState(false, false);
      const key = savedKey(page.product.canonicalUrl);
      void chrome.storage.local.get(key).then((values) => {
        if (current !== session || session.busy) return;
        session.saved = typeof values[key] === "string";
        view.triggerState(session.saved, false);
      }).catch(() => void 0);
    }
    view.mount(page.purchaseButton, page.abovePurchase || !!page.purchaseButton, page.retailer);
  }
  function schedule() {
    navigate();
    if (frame) return;
    frame = window.setTimeout(() => {
      frame = 0;
      scan();
    }, 140);
  }
  function productFields(product) {
    const fields = captureFields(product);
    return {
      ...fields,
      title: fields.title.slice(0, 500),
      brand: fields.brand?.slice(0, 200),
      model: fields.model?.slice(0, 200),
      gtin: fields.gtin?.slice(0, 64),
      currency: fields.currency?.slice(0, 8),
      imageUrl: fields.imageUrl && fields.imageUrl.length <= 2e3 ? fields.imageUrl : null,
      details: { ...product.details, images: product.details.images?.filter((url2) => url2.length <= 2e3) }
    };
  }
  async function send(message) {
    try {
      return await chrome.runtime.sendMessage(message) ?? { ok: false, status: 0 };
    } catch {
      return { ok: false, status: 0 };
    }
  }
  async function act(action) {
    navigate();
    const session = current;
    if (!session || session.busy) return;
    const product = session.product;
    const base = { type: "lurk:wishlist", page: product.url, key: product.canonicalUrl };
    let message;
    if (action === "save") message = { ...base, action, capture: productFields(product) };
    else if (action === "open") message = { ...base, action };
    else if (!session.item) return;
    else if (action === "remove") message = { ...base, action, item: session.item };
    else message = { ...base, action, item: session.item, note: view.note.value.trim() };
    if (action === "save" || action === "open") session.retry = action;
    if (!session.noteStarted) {
      view.note.value = "";
      session.noteStarted = true;
    }
    const noteBeforeRequest = view.note.value;
    session.busy = true;
    const editing = action === "note" || action === "remove";
    view.triggerState(session.saved, true);
    view.panelState({
      saved: editing,
      pending: !editing,
      busy: true,
      status: ""
    });
    view.setProduct(product);
    view.show();
    const result = await send(message);
    navigate();
    if (current !== session) return;
    if (!result.ok && result.status === 409 && editing) {
      const latest = await send({ ...base, action: "open" });
      navigate();
      if (current !== session) return;
      if (latest.ok) {
        session.item = latest.item;
        session.saved = !!latest.item;
      }
    }
    session.busy = false;
    if (result.ok) {
      session.item = result.item;
      session.saved = !!result.item;
      if (view.note.value === noteBeforeRequest) view.note.value = result.item?.note ?? "";
      view.panelState({
        saved: session.saved,
        retry: action === "open" && !session.saved,
        status: action === "note" && session.saved ? "Note saved." : action === "remove" ? "Removed from your wishlist." : !session.saved ? "This item is no longer saved." : ""
      });
      if (!session.saved) session.retry = "save";
    } else {
      // Accounts are created automatically, so there's nothing to sign in to: a refused request is just retried.
      const signIn = false;
      view.panelState({
        saved: editing && session.saved,
        pending: !editing,
        error: true,
        retry: !editing,
        signIn,
        status: signIn ? "Open Lurk to sign in, then try again." : result.status === 409 ? "This item changed. Review it and try again." : action === "note" ? "Your note couldn\u2019t be saved. Try again." : action === "remove" ? "This item couldn\u2019t be removed. Try again." : "We couldn\u2019t reach your wishlist. Try again."
      });
    }
    view.triggerState(session.saved, false);
  }
  view.trigger.addEventListener("click", (event) => {
    if (!event.isTrusted || !current || current.busy) return;
    if (view.open) view.dismiss(true);
    else void act(current.saved ? "open" : "save");
  });
  view.saveNote.addEventListener("click", (event) => {
    if (event.isTrusted) void act("note");
  });
  view.remove.addEventListener("click", (event) => {
    if (event.isTrusted) void act("remove");
  });
  view.retry.addEventListener("click", (event) => {
    if (event.isTrusted && current) void act(current.retry);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !current || current.busy) return;
    const change = changes[savedKey(current.product.canonicalUrl)];
    if (!change) return;
    current.saved = typeof change.newValue === "string";
    view.triggerState(current.saved, false);
    if (!current.saved && view.open) {
      current.item = null;
      current.retry = "save";
      view.panelState({ saved: false, status: "This item is no longer saved.", retry: true });
    }
  });
  const mutation = new MutationObserver((records) => {
    if (records.some(({ target }) => target !== view.host)) schedule();
  });
  mutation.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["action", "content", "href", "data-href", "hidden", "aria-hidden", "aria-label"]
  });
  window.addEventListener("popstate", schedule);
  const navigation = window.navigation;
  navigation?.addEventListener("currententrychange", schedule);
  if (!navigation) window.setInterval(() => {
    if (locationKey !== canonicalizeUrl(location.href)) schedule();
  }, 400);
  scan();
}
