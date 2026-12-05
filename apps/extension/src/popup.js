// Recovered from the v0.1.10 build (its source was never committed): the app code of this entry point,
// in the bundle's order, with section comments naming the original files. Edit freely.
import { canonicalizeUrl, format, huf } from "@lurk/shared";
import { lurkFetch, openWishlist, restoreWithTelegram, sendTelegramCode } from "./account.js";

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
  crumbEls.forEach((el2) => {
    const t = (el2.textContent ?? "").replace(/\s+/g, " ").trim();
    if (t && t.length <= 80 && !breadcrumbs.includes(t)) breadcrumbs.push(t);
  });
  const h1 = document.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim() || null;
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

// src/shop.ts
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

// src/idempotency.ts
async function idempotencyKey(canonicalUrl, comment, now = Date.now()) {
  const bucket = Math.floor(now / 6e4);
  const bytes = new TextEncoder().encode(`${canonicalUrl}
${comment}
${bucket}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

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

// src/wishlist-message.ts
var savedKey = (key) => `wishlist:${key}`;

// src/popup.ts
var app = document.getElementById("app");
document.getElementById("close").addEventListener("click", () => window.close());
var TAG_ICON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 12.2V4.5A1.5 1.5 0 0 1 4.5 3h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-7.1 7.1a1.5 1.5 0 0 1-2.1 0z"/><circle cx="7.8" cy="7.8" r="1.4"/></svg>';
var draftKey = (p) => `draft:${p.canonicalUrl}`;
function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
async function readActiveTab() {
  const forced = Number(new URLSearchParams(location.search).get("tabId"));
  const tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (!tabId) throw new Error("No active tab");
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: collectPageData });
  if (!res?.result) throw new Error("Couldn't read this page");
  return res.result;
}
function priceLabel(p) {
  if (p.price == null) return "price not found";
  if ((p.currency ?? "HUF").toUpperCase() === "HUF") return format(huf(p.price));
  return `${p.price} ${p.currency}`;
}
var AVAILABILITY = {
  in_stock: ["In stock", "moss"],
  out_of_stock: ["Out of stock", "rust"],
  preorder: ["Pre-order", "rust"],
  limited: ["Limited stock", "rust"]
};
function productFacts(p) {
  const d = p.details;
  const out = [];
  if (d.availability) out.push(AVAILABILITY[d.availability]);
  if (d.rating != null) out.push([`Rated ${d.rating.toFixed(1)}/5`, ""]);
  if (d.category) out.push([d.category.split(" \u203A ").pop(), ""]);
  return out.slice(0, 4);
}
async function render(p) {
  const stored = await chrome.storage.local.get(draftKey(p));
  const draft = stored[draftKey(p)] ?? "";
  const titleInput = el("input", { value: p.title });
  const comment = el("textarea", { id: "comment", placeholder: "e.g. Need to assemble my wardrobe but this seems expensive.", value: draft, maxLength: 1e3 });
  const priceInput = el("input", { placeholder: "Price in Ft (optional)", inputMode: "numeric" });
  const button = el("button", { className: "primary", type: "button", textContent: "Add to wishlist" });
  const status = el("div", { className: "status", role: "status" });
  comment.addEventListener("input", () => {
    void chrome.storage.local.set({ [draftKey(p)]: comment.value });
  });
  const thumb = el("div", { className: "thumb" });
  const candidates = [...new Set([p.imageUrl, ...p.details.images ?? []].filter((u) => !!u))];
  let imageUrl = null;
  const tryImage = (i) => {
    if (i >= candidates.length) {
      imageUrl = null;
      thumb.innerHTML = TAG_ICON;
      return;
    }
    const img = el("img", { src: candidates[i], alt: "", referrerPolicy: "no-referrer" });
    img.addEventListener("load", () => imageUrl = candidates[i]);
    img.addEventListener("error", () => tryImage(i + 1));
    thumb.replaceChildren(img);
  };
  tryImage(0);
  const facts = productFacts(p);
  const price = p.price == null ? el("span", { textContent: "Price not found" }) : el("b", { textContent: priceLabel(p) });
  const productCard = el(
    "section",
    { className: "head" },
    el(
      "div",
      { className: "product" },
      thumb,
      el("div", {}, el("p", { className: "title", textContent: p.title }), el("p", { className: "meta" }, price, ` \xB7 ${p.retailer}`))
    ),
    ...facts.length ? [el("p", { className: "facts" }, ...facts.flatMap(([text, tone], i) => [...i ? [" \xB7 "] : [], el("span", { className: tone, textContent: text })]))] : [],
    ...p.extraction.title === "document" ? [el("label", { textContent: "Product name" }), titleInput, el("p", { className: "hint", textContent: "We couldn't read product details here, so check the name." })] : [],
    ...p.price == null ? [el("label", { textContent: "Price" }), priceInput] : []
  );
  app.replaceChildren(
    productCard,
    el(
      "section",
      {},
      el("label", { textContent: "Why do you want it?", htmlFor: "comment" }),
      comment,
      el("p", { className: "hint", textContent: "Optional, but it's what makes the advice yours." }),
      button
    ),
    status
  );
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Saving\u2026";
    status.replaceChildren();
    const manualPrice = p.price == null ? parsePrice(priceInput.value) : null;
    const extraction = { ...p.extraction };
    if (manualPrice != null) extraction.price = "manual";
    if (p.extraction.title === "document" && titleInput.value !== p.title) extraction.title = "manual";
    const body = {
      ...captureFields(p),
      title: (p.extraction.title === "document" ? titleInput.value : p.title).trim() || p.retailer,
      imageUrl: imageUrl ?? p.imageUrl,
      price: p.price ?? manualPrice,
      currency: p.price != null ? p.currency : manualPrice != null ? "HUF" : null,
      comment: comment.value.trim() || null,
      extraction,
      idempotencyKey: await idempotencyKey(p.canonicalUrl, comment.value.trim())
    };
    try {
      const res = await lurkFetch(API, "/api/captures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? `HTTP ${res.status}`);
      await chrome.storage.local.remove(draftKey(p));
      await chrome.storage.local.set({ [savedKey(p.canonicalUrl)]: data.missionId }).catch(() => void 0);
      const link = el("button", { className: "open link-btn", type: "button", textContent: "Open my wishlist" });
      link.addEventListener("click", () => void openWishlist(API).catch((err) => (link.textContent = err.message)));
      status.replaceChildren(
        el(
          "div",
          { className: "notice ok" },
          el("p", { className: "strong", textContent: "Saved. Your agent is comparing offers." }),
          link,
          ...(data.warnings ?? []).map((w) => el("p", { className: "warn", textContent: w }))
        )
      );
      button.textContent = "Saved";
      button.classList.add("done");
    } catch (e) {
      status.replaceChildren(
        el(
          "div",
          { className: "notice error" },
          el("p", { className: "strong", textContent: `Couldn't save: ${e.message}` }),
          el("p", { className: "hint", textContent: "Your comment is kept. Check your connection and try again." })
        )
      );
      button.disabled = false;
      button.textContent = "Retry";
    }
  });
}
// Account actions on every screen: open the website signed in, or switch to an account that has Telegram.
function accountFooter() {
  const open = el("button", { className: "link-btn", type: "button", textContent: "Open my wishlist" });
  const restore = el("button", { className: "link-btn muted", type: "button", textContent: "Already use Lurk? Restore with Telegram" });
  const box = el("footer", { className: "account" }, open, restore);
  open.addEventListener("click", async () => {
    open.disabled = true;
    try {
      await openWishlist(API);
      window.close();
    } catch (err) {
      open.disabled = false;
      open.textContent = `Couldn't open it: ${err.message}`;
    }
  });
  restore.addEventListener("click", () => box.replaceChildren(restoreForm()));
  return box;
}

function restoreForm() {
  const username = el("input", { placeholder: "Your Telegram @username", autocomplete: "username" });
  const code = el("input", { placeholder: "Code from @lurkagentbot", inputMode: "numeric", hidden: true });
  const go = el("button", { className: "primary", type: "button", textContent: "Send me a code" });
  const note = el("p", { className: "hint", textContent: "Works when your Telegram is connected to Lurk (Profile → Connect Telegram). This browser then uses that wishlist." });
  let sent = false;
  go.addEventListener("click", async () => {
    go.disabled = true;
    try {
      if (!sent) {
        const r = await sendTelegramCode(API, username.value);
        sent = true;
        code.hidden = false;
        go.textContent = "Restore my wishlist";
        note.textContent = `Code sent to ${r.sentTo} in Telegram.`;
      } else {
        await restoreWithTelegram(API, username.value, code.value);
        note.textContent = "Done: this browser now uses your wishlist.";
        go.hidden = true;
      }
    } catch (err) {
      note.textContent = err.message;
    }
    go.disabled = false;
  });
  return el("section", { className: "restore" }, el("label", { textContent: "Restore your wishlist" }), username, code, go, note);
}

(async () => {
  try {
    const raw = await readActiveTab();
    await render(parseShopProduct(raw));
    app.append(accountFooter());
  } catch (e) {
    app.replaceChildren(
      el(
        "div",
        { className: "head" },
        el("p", { className: "title", textContent: "This doesn't look like a product page" }),
        el("p", { className: "meta", textContent: "Open a product in your shop, then click Lurk again." }),
        el("p", { className: "hint", textContent: e.message })
      ),
      accountFooter()
    );
  }
})();
