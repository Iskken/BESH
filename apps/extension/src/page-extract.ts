/**
 * Runs INSIDE the retailer page via chrome.scripting.executeScript (active tab, after a user click).
 * Must be fully self-contained: Chrome serialises this function's source, so it can't use imports
 * or outer helpers. It only collects raw strings; parsing happens in the popup (parse.ts).
 */
export interface RawPageData {
  url: string;
  canonical: string | null;
  documentTitle: string;
  ldJson: string[];
  meta: Record<string, string>;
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
  return {
    url: location.href,
    canonical: canonicalEl ? canonicalEl.getAttribute("href") : null,
    documentTitle: document.title,
    ldJson,
    meta,
  };
}
