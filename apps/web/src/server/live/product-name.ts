/**
 * Product name for a starting page we can't (or may not) read a price from: Facebook Marketplace,
 * Amazon, Alza, or a supported store's page without a structured price. The name is only used to search
 * the supported stores; it's untrusted text and never reaches an LLM except as <product_data>.
 */

const GENERIC = /^(facebook|marketplace|log ?in|sign ?in|bejelentkezés|belépés|amazon(\.\w+)?|alza(\.hu)?|emag(\.hu)?|home|főoldal|404|not found|nem található|oldal nem található|access denied|just a moment.*|checking your browser.*)$/i;

/** Drop " - eMAG.hu", " | Alza.hu", " : Amazon.de: Sport & Freizeit" and similar shop suffixes. */
export function cleanTitle(title: string, host: string): string | null {
  const site = host.replace(/^www\./, "").split(".")[0].toLowerCase();
  const parts = title
    .split(/\s+[|–—]\s+|\s+-\s+|\s+:\s+/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p && !p.toLowerCase().includes(site) && !GENERIC.test(p));
  // The product name comes first in shop titles; later parts are features or the shop's name.
  const best = parts.find((p) => p.length >= 6 && /[a-z]/i.test(p));
  return best ? best.slice(0, 200) : null;
}

/** Path segments that are ids, not words: "dp", "p", ASINs (B0CG6LMQHH), "d7897440", "p87091", numbers. */
const ID_SEGMENT = /^(dp|gp|p|pd|item|termek|termekek|product|products|shop|marketplace|[a-z]?\d{4,}|b0[a-z0-9]{8})$/i;

/** "…/Garmin-Vivoactive-Fitness-Display-Analysis/dp/B0CG6LMQHH" → "Garmin Vivoactive Fitness Display Analysis". */
export function nameFromUrl(url: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const candidates = path
    .split("/")
    .map((seg) => seg.replace(/\.(html?|php|aspx?)$/i, ""))
    .map((seg) =>
      seg
        .split(/[-_+]+/)
        .filter((w) => w && !ID_SEGMENT.test(w))
        .join(" "),
    )
    .filter((s) => s.split(" ").length >= 2 && /[a-z]{3}/i.test(s));
  const best = candidates.sort((a, b) => b.split(" ").length - a.split(" ").length)[0];
  return best ? best.slice(0, 200) : null;
}
