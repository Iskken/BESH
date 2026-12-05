import type { RawPageData } from "./product-parse";

/**
 * Server-side counterpart of the extension's collectPageData(): pull the raw strings the parser needs
 * out of fetched HTML without a DOM. Everything returned is untrusted retailer content.
 */

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

const text = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

export function htmlToRawPage(html: string, url: string): RawPageData {
  const ldJson = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].map((m) =>
    m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, ""),
  );
  const meta: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const k = a.property || a.name || a.itemprop;
    if (k && a.content && !(k in meta)) meta[k] = a.content;
  }
  let canonical: string | null = null;
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    // Microdata availability is usually <link itemprop="availability" href="https://schema.org/InStock">.
    if (a.itemprop && a.href && !(a.itemprop in meta)) meta[a.itemprop] = a.href;
    if (a.rel?.toLowerCase().split(/\s+/).includes("canonical") && a.href) {
      canonical = a.href;
      break;
    }
  }
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  return {
    url,
    canonical,
    documentTitle: title ? text(title[1]) : "",
    ldJson,
    meta,
    h1: h1 ? text(h1[1]) || null : null,
  };
}
