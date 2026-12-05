/**
 * Runs INSIDE the retailer page via chrome.scripting.executeScript (active tab, after a user click).
 * Must be fully self-contained: Chrome serialises this function's source, so it can't use imports
 * or outer helpers. It only collects raw strings; parsing happens in the popup (parse.ts).
 * Everything collected here is untrusted retailer content.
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

export function collectPageData(): RawPageData {
  const ldJson = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(
    (s) => s.textContent ?? "",
  );
  const meta: Record<string, string> = {};
  document.querySelectorAll("meta[property], meta[name], meta[itemprop]").forEach((m) => {
    const k = m.getAttribute("property") || m.getAttribute("name") || m.getAttribute("itemprop");
    const v = m.getAttribute("content");
    if (k && v && !(k in meta)) meta[k] = v;
  });
  const canonicalEl = document.querySelector('link[rel="canonical"]');

  const abs = (u: string | null | undefined): string | null => {
    if (!u || u.startsWith("data:") || u.startsWith("blob:")) return null;
    try {
      const href = new URL(u.trim(), location.href).href;
      return /^https?:/.test(href) ? href : null;
    } catch {
      return null;
    }
  };
  const fromSrcset = (s: string | null): string | null => {
    if (!s) return null;
    const parts = s.split(",").map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
    return parts[parts.length - 1] ?? null; // largest candidate is usually last
  };
  const imgUrl = (img: HTMLImageElement): string | null =>
    abs(
      img.currentSrc ||
        img.getAttribute("data-src") ||
        img.getAttribute("data-lazy-src") ||
        img.getAttribute("data-original") ||
        fromSrcset(img.getAttribute("data-srcset") || img.getAttribute("srcset")) ||
        img.getAttribute("src"),
    );

  const images: string[] = [];
  const push = (u: string | null) => {
    if (u && !images.includes(u) && !/\.svg(\?|$)/i.test(u) && !/(logo|sprite|icon|placeholder|blank)\b/i.test(u)) images.push(u);
  };
  push(abs(document.querySelector('link[rel="image_src"]')?.getAttribute("href")));
  document.querySelectorAll<HTMLImageElement>('img[itemprop="image"]').forEach((i) => push(imgUrl(i)));
  // Largest visible images: on almost every shop the main product photo is the biggest picture on screen.
  Array.from(document.images)
    .map((img) => {
      const r = img.getBoundingClientRect();
      return { img, area: r.width * r.height, top: r.top + window.scrollY };
    })
    .filter((x) => x.area >= 150 * 150 && x.top < 2000)
    .sort((a, b) => b.area - a.area)
    .slice(0, 4)
    .forEach((x) => push(imgUrl(x.img)));

  const crumbEls = document.querySelectorAll(
    '[itemtype*="BreadcrumbList"] [itemprop="name"], nav[aria-label*="readcrumb" i] li, ol.breadcrumb li, .breadcrumb li, .breadcrumbs li, .breadcrumbs a',
  );
  const breadcrumbs: string[] = [];
  crumbEls.forEach((el) => {
    const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (t && t.length <= 80 && !breadcrumbs.includes(t)) breadcrumbs.push(t);
  });

  const h1 = document.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim() || null;

  return {
    url: location.href,
    canonical: canonicalEl ? canonicalEl.getAttribute("href") : null,
    documentTitle: document.title,
    ldJson,
    meta,
    h1,
    domImages: images.slice(0, 6),
    breadcrumbs: breadcrumbs.slice(0, 8),
  };
}
