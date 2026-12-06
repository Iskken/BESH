/**
 * Amazon pages start with a hidden screen-reader heading ("Product summary presents key product
 * information. Keyboard shortcut shift + ALT + opt + D"). Older extension builds read it as the
 * product name. Such a title is not the product: replace it with the name from the page URL.
 */
const A11Y_TITLE = /keyboard shortcut|product summary presents key product information/i;

export function isBogusTitle(title: string): boolean {
  return A11Y_TITLE.test(title);
}

/** Amazon product URLs carry the name as a slug: /Some-Product-Name/dp/B0XXXX. */
export function titleFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    const dp = parts.findIndex((p) => p === "dp" || p === "gp");
    const slug = dp > 0 ? parts[dp - 1] : null;
    if (!slug || /^[A-Z0-9]{10}$/.test(slug)) return null;
    const name = decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    return name.length >= 3 ? name : null;
  } catch {
    return null;
  }
}

export function cleanCaptureTitle(title: string, url: string): string {
  const t = title.trim();
  if (!isBogusTitle(t)) return t;
  return titleFromUrl(url) ?? (() => {
    try {
      return `Product on ${new URL(url).hostname.replace(/^www\./, "")}`;
    } catch {
      return "Product";
    }
  })();
}
