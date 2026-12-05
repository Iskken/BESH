import type { ProductDetails } from "./api";

/**
 * Shared product-page parser (WP10): used by the extension popup and by the server's page fetcher.
 * Input is raw, untrusted page data; output is structured fields only.
 */
export interface RawPageData {
  url: string;
  canonical: string | null;
  documentTitle: string;
  ldJson: string[];
  meta: Record<string, string>;
  /** First <h1> text, a better title fallback than document.title (which carries the shop name). */
  h1?: string | null;
  /** Product photo candidates from the DOM, absolute URLs, best first. */
  domImages?: string[];
  /** Breadcrumb trail from the DOM, e.g. ["Home", "Tools", "Screwdrivers"]. */
  breadcrumbs?: string[];
}

export type FieldSource = "json_ld" | "og" | "microdata" | "dom" | "document" | "manual";

export interface ExtractedProduct {
  url: string;
  canonicalUrl: string;
  retailer: string;
  title: string;
  brand: string | null;
  model: string | null;
  gtin: string | null;
  imageUrl: string | null;
  price: number | null; // integer, in `currency`
  currency: string | null;
  /** Shipping in `currency`; null when the page doesn't say. 0 only when the page explicitly says free. */
  shipping: number | null;
  sku: string | null;
  availability: ProductDetails["availability"];
  /** Variant facts from structured data (case size, colour), used for product identity. */
  size: string | null;
  color: string | null;
  /** Basic facts from the page. Untrusted retailer text: displayed as plain text, never sent to the LLM. */
  details: ProductDetails;
  extraction: Record<string, FieldSource>;
}

type Node = Record<string, unknown>;

const str = (v: unknown): string | null => {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number") return String(v);
  return null;
};

function nameOf(v: unknown): string | null {
  if (Array.isArray(v)) return nameOf(v[0]);
  if (v && typeof v === "object") return str((v as Node).name);
  return str(v);
}

function imagesOf(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(imagesOf);
  if (v && typeof v === "object") {
    const u = str((v as Node).url) ?? str((v as Node).contentUrl);
    return u ? [u] : [];
  }
  const u = str(v);
  return u ? [u] : [];
}

/** Resolve against the page URL; keep only http(s). */
export function absoluteUrl(u: string, base: string): string | null {
  try {
    const href = new URL(u.trim(), base).href;
    return /^https?:/.test(href) ? href : null;
  } catch {
    return null;
  }
}

/** Strip tags and entities-lite, collapse whitespace, cut on a word boundary. */
export function cleanText(v: unknown, max = 600): string | null {
  const s = str(v);
  if (!s) return null;
  const t = s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40))}…`;
}

export function availabilityOf(v: unknown): ProductDetails["availability"] {
  const s = str(v)?.toLowerCase().replace(/^https?:\/\/schema\.org\//, "").replace(/[\s_-]/g, "");
  if (!s) return null;
  if (["instock", "onlineonly"].includes(s)) return "in_stock";
  if (["outofstock", "soldout", "discontinued", "oos"].includes(s)) return "out_of_stock";
  if (["preorder", "presale", "backorder"].includes(s)) return "preorder";
  if (["limitedavailability", "instoreonly"].includes(s)) return "limited";
  return null;
}

function ratingOf(product: Node): { rating: number | null; reviewCount: number | null } {
  const r = product.aggregateRating as Node | undefined;
  if (!r || typeof r !== "object") return { rating: null, reviewCount: null };
  const value = Number(str(r.ratingValue)?.replace(",", "."));
  const best = Number(str(r.bestRating)?.replace(",", ".") ?? 5) || 5;
  const count = Number(str(r.reviewCount) ?? str(r.ratingCount));
  const rating = Number.isFinite(value) && value > 0 ? Math.round(Math.min(5, (value / best) * 5) * 10) / 10 : null;
  return { rating, reviewCount: Number.isInteger(count) && count >= 0 ? count : null };
}

function breadcrumbsFromLd(blocks: string[]): string[] {
  for (const b of blocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(b);
    } catch {
      continue;
    }
    const list = flatten(parsed).find((n) => n["@type"] === "BreadcrumbList");
    const items = list?.itemListElement;
    if (Array.isArray(items)) {
      return items
        .map((i) => (i && typeof i === "object" ? (str((i as Node).name) ?? nameOf((i as Node).item)) : null))
        .filter((x): x is string => !!x);
    }
  }
  return [];
}

/** "Home › Tools › Screwdrivers › This product" → "Tools › Screwdrivers". */
export function categoryFrom(crumbs: string[], title: string): string | null {
  const t = title.toLowerCase();
  const kept = crumbs
    .map((c) => c.trim())
    .filter((c) => c && !/^(home|főoldal|kezdőlap|start|shop)$/i.test(c) && c.toLowerCase() !== t && !t.startsWith(c.toLowerCase()));
  return kept.length ? kept.slice(-3).join(" › ") : null;
}

function isProduct(n: Node): boolean {
  const t = n["@type"];
  const types = Array.isArray(t) ? t : [t];
  return types.some((x) => typeof x === "string" && x.toLowerCase() === "product");
}

/** All JSON-LD nodes, flattening arrays and @graph. */
function flatten(v: unknown, out: Node[] = []): Node[] {
  if (Array.isArray(v)) v.forEach((x) => flatten(x, out));
  else if (v && typeof v === "object") {
    const n = v as Node;
    out.push(n);
    if (n["@graph"]) flatten(n["@graph"], out);
  }
  return out;
}

export function findJsonLdProduct(blocks: string[]): Node | null {
  for (const b of blocks) {
    let parsed: unknown;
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

/**
 * Parse a displayed price into an integer amount. Handles "12 990", "12990.00", "12.990" (HU thousands),
 * "12,990.50", "1.234,56". Returns null when it isn't a price.
 */
export function parsePrice(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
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
    // "12.990" / "12,990" / "1.234.567" → thousands; "12990.5" / "12,99" → decimal.
    s = parts.length > 2 || tail.length === 3 ? parts.join("") : parts.join(".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function shippingOf(offer: Node | null, currency: string | null): number | null {
  const details = offer?.shippingDetails;
  const list = Array.isArray(details) ? details : details ? [details] : [];
  for (const d of list) {
    if (!d || typeof d !== "object") continue;
    const rate = (d as Node).shippingRate as Node | undefined;
    if (!rate || typeof rate !== "object") continue;
    const cur = str(rate.currency);
    if (cur && currency && cur.toUpperCase() !== currency.toUpperCase()) continue;
    const v = parsePrice(rate.value ?? rate.price);
    if (v != null) return v; // an explicit 0 means the page says shipping is free
  }
  return null;
}

function offerOf(product: Node): { price: number | null; currency: string | null; offer: Node | null } {
  const offers = product.offers;
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const o of list) {
    if (!o || typeof o !== "object") continue;
    const n = o as Node;
    const spec = (n.priceSpecification ?? null) as Node | null;
    const price = parsePrice(n.price ?? n.lowPrice ?? spec?.price);
    if (price != null) return { price, currency: str(n.priceCurrency) ?? str(spec?.priceCurrency), offer: n };
  }
  return { price: null, currency: null, offer: null };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** JSON-LD Product → og/product meta tags → document title + URL (architecture §9). */
export function parseProduct(raw: RawPageData, canonicalize: (u: string) => string): ExtractedProduct {
  const extraction: Record<string, FieldSource> = {};
  const url = raw.url;
  let canonicalUrl = canonicalize(url);
  if (raw.canonical) {
    try {
      canonicalUrl = canonicalize(new URL(raw.canonical, url).toString());
    } catch {
      /* keep page URL */
    }
  }
  const out: ExtractedProduct = {
    url,
    canonicalUrl,
    retailer: hostOf(url),
    title: "",
    brand: null,
    model: null,
    gtin: null,
    imageUrl: null,
    price: null,
    currency: null,
    shipping: null,
    sku: null,
    availability: null,
    size: null,
    color: null,
    details: {},
    extraction,
  };
  const set = <K extends keyof ExtractedProduct>(k: K, v: ExtractedProduct[K] | null, src: FieldSource) => {
    if (v == null || v === "" || (out[k] != null && out[k] !== "")) return;
    out[k] = v as ExtractedProduct[K];
    extraction[k] = src;
  };

  const images: string[] = [];
  const p = findJsonLdProduct(raw.ldJson);
  if (p) {
    set("title", str(p.name), "json_ld");
    set("brand", nameOf(p.brand), "json_ld");
    set("model", str(p.mpn) ?? nameOf(p.model), "json_ld");
    set("gtin", str(p.gtin13) ?? str(p.gtin) ?? str(p.gtin12) ?? str(p.gtin14) ?? str(p.gtin8), "json_ld");
    set("sku", str(p.sku), "json_ld");
    set("size", nameOf(p.size), "json_ld");
    set("color", nameOf(p.color), "json_ld");
    const ldImages = imagesOf(p.image);
    set("imageUrl", ldImages[0] ?? null, "json_ld");
    images.push(...ldImages);
    const o = offerOf(p);
    set("price", o.price, "json_ld");
    if (o.price != null) set("currency", o.currency, "json_ld");
    set("shipping", shippingOf(o.offer, o.currency), "json_ld");
    set("availability", availabilityOf(o.offer?.availability), "json_ld");
  }

  const m = raw.meta;
  set("title", str(m["og:title"]), "og");
  const metaImage = str(m["og:image"]) ?? str(m["og:image:url"]) ?? str(m["og:image:secure_url"]) ?? str(m["twitter:image"]) ?? str(m["image"]);
  set("imageUrl", metaImage, "og");
  if (metaImage) images.push(metaImage);
  const ogPrice = parsePrice(m["product:price:amount"] ?? m["og:price:amount"]);
  set("price", ogPrice, "og");
  if (ogPrice != null) set("currency", str(m["product:price:currency"] ?? m["og:price:currency"]), "og");
  set("brand", str(m["product:brand"]), "og");
  set("availability", availabilityOf(m["product:availability"] ?? m["og:availability"]), "og");
  set("sku", str(m["product:retailer_item_id"]), "og");
  set("color", str(m["product:color"]), "og");

  // schema.org microdata (<meta itemprop="price" …>), used by shops without JSON-LD.
  const mdPrice = parsePrice(m["price"] ?? m["lowPrice"]);
  set("price", mdPrice, "microdata");
  if (mdPrice != null) set("currency", str(m["priceCurrency"]), "microdata");
  set("gtin", str(m["gtin13"]) ?? str(m["gtin"]) ?? str(m["gtin12"]) ?? str(m["gtin14"]) ?? str(m["gtin8"]), "microdata");
  set("sku", str(m["sku"]), "microdata");
  set("model", str(m["mpn"]), "microdata");
  set("brand", str(m["brand"]), "microdata");
  set("availability", availabilityOf(m["availability"]), "microdata");

  set("title", str(raw.h1), "dom");
  set("imageUrl", raw.domImages?.[0] ?? null, "dom");
  images.push(...(raw.domImages ?? []));
  set("title", str(raw.documentTitle), "document");
  if (!out.title) {
    out.title = out.retailer;
    extraction.title = "document";
  }

  // Images: absolute, de-duplicated, product photo first.
  if (out.imageUrl) out.imageUrl = absoluteUrl(out.imageUrl, url);
  const gallery: string[] = [];
  for (const u of [out.imageUrl, ...images]) {
    const a = u ? absoluteUrl(u, url) : null;
    if (a && !gallery.includes(a)) gallery.push(a);
  }
  if (!out.imageUrl && gallery[0]) out.imageUrl = gallery[0];

  const d: ProductDetails = {};
  const description = cleanText(p?.description) ?? cleanText(m["og:description"]) ?? cleanText(m["description"]);
  if (description) d.description = description;
  const crumbs = breadcrumbsFromLd(raw.ldJson);
  const category = cleanText(p?.category, 200) ?? categoryFrom(crumbs.length ? crumbs : (raw.breadcrumbs ?? []), out.title);
  if (category) d.category = category;
  const sku = cleanText(p?.sku, 100) ?? cleanText(m["product:retailer_item_id"], 100);
  if (sku) d.sku = sku;
  const color = cleanText(p?.color, 100) ?? cleanText(m["product:color"], 100);
  if (color) d.color = color;
  const offers = p?.offers;
  const firstOffer = (Array.isArray(offers) ? offers[0] : offers) as Node | undefined;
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
