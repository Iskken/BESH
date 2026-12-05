import type { RawPageData } from "./page-extract";

export type FieldSource = "json_ld" | "og" | "document" | "manual";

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

function imageOf(v: unknown): string | null {
  if (Array.isArray(v)) return imageOf(v[0]);
  if (v && typeof v === "object") return str((v as Node).url) ?? str((v as Node).contentUrl);
  return str(v);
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

function offerOf(product: Node): { price: number | null; currency: string | null } {
  const offers = product.offers;
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const o of list) {
    if (!o || typeof o !== "object") continue;
    const n = o as Node;
    const spec = (n.priceSpecification ?? null) as Node | null;
    const price = parsePrice(n.price ?? n.lowPrice ?? spec?.price);
    if (price != null) return { price, currency: str(n.priceCurrency) ?? str(spec?.priceCurrency) };
  }
  return { price: null, currency: null };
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
    extraction,
  };
  const set = <K extends keyof ExtractedProduct>(k: K, v: ExtractedProduct[K] | null, src: FieldSource) => {
    if (v == null || v === "" || (out[k] != null && out[k] !== "")) return;
    out[k] = v as ExtractedProduct[K];
    extraction[k] = src;
  };

  const p = findJsonLdProduct(raw.ldJson);
  if (p) {
    set("title", str(p.name), "json_ld");
    set("brand", nameOf(p.brand), "json_ld");
    set("model", str(p.mpn) ?? nameOf(p.model), "json_ld");
    set("gtin", str(p.gtin13) ?? str(p.gtin) ?? str(p.gtin12) ?? str(p.gtin14) ?? str(p.gtin8), "json_ld");
    set("imageUrl", imageOf(p.image), "json_ld");
    const o = offerOf(p);
    set("price", o.price, "json_ld");
    if (o.price != null) set("currency", o.currency, "json_ld");
  }

  const m = raw.meta;
  set("title", str(m["og:title"]), "og");
  set("imageUrl", str(m["og:image"]), "og");
  const ogPrice = parsePrice(m["product:price:amount"] ?? m["og:price:amount"]);
  set("price", ogPrice, "og");
  if (ogPrice != null) set("currency", str(m["product:price:currency"] ?? m["og:price:currency"]), "og");
  set("brand", str(m["product:brand"]), "og");

  set("title", str(raw.documentTitle), "document");
  if (!out.title) {
    out.title = out.retailer;
    extraction.title = "document";
  }
  return out;
}
