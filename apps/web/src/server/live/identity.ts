/**
 * Product identity for live offers (architecture §5.1, WP10). Pure code, no LLM.
 *
 * - exact ("gtin"): same normalized GTIN.
 * - likely ("model_variant"): same brand + model family, and the variant (case size, colour,
 *   manufacturer part number, bundle) doesn't conflict. Shown as "Likely the same product, confirm?".
 * - otherwise: an alternative. A variant (42 mm vs 46 mm, Venu 3 vs Venu 3S, a bundle) is never
 *   the same product unless the GTIN matches.
 */

export type MatchConfidence = "gtin" | "model_variant" | "user_confirmed";

export interface ProductIdentity {
  title: string;
  brand: string | null;
  model: string | null;
  gtin: string | null;
  sku?: string | null;
  size?: string | null;
  color?: string | null;
}

export interface ProductKey {
  gtin: string | null;
  brand: string | null;
  family: string | null;
  sizeMm: number | null;
  colors: string[];
  /** Storage, e.g. "256gb" (the largest size in the title: "8/256GB" is 256 GB storage). */
  storage: string | null;
  /** Case/band materials that mark an edition (leather band, titanium bezel, sapphire glass). */
  materials: string[];
  partNumbers: string[];
  bundle: boolean;
}

/** Digits only, leading zeros dropped (EAN-13 "0753759314743" = UPC "753759314743"). */
export function normalizeGtin(s: string | null | undefined): string | null {
  const d = (s ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return d.length >= 7 && d.length <= 14 ? d : null;
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const tokens = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Colour words (HU + EN) → one canonical name each. */
const COLORS: Record<string, string> = {
  fekete: "black", black: "black", grafit: "black", graphite: "black",
  feher: "white", white: "white",
  ezust: "silver", silver: "silver",
  szurke: "gray", grey: "gray", gray: "gray", slate: "gray", pala: "gray",
  arany: "gold", gold: "gold", kremarany: "gold", rozsaarany: "rosegold",
  elefantcsont: "ivory", ivory: "ivory",
  kek: "blue", blue: "blue", navy: "blue",
  zold: "green", green: "green",
  piros: "red", red: "red",
  rozsaszin: "pink", pink: "pink",
  bezs: "beige", beige: "beige",
  lila: "purple", purple: "purple", orchid: "purple", orchidea: "purple", levendula: "purple", lavender: "purple",
  narancs: "orange", orange: "orange", sarga: "yellow", yellow: "yellow", barna: "brown", brown: "brown",
  burgundi: "burgundy", burgundy: "burgundy", gleccser: "glacier", gleccserszin: "glacier", glacier: "glacier",
  korall: "coral", coral: "coral", menta: "mint", mint: "mint", zsalya: "sage", sage: "sage",
};

/** Edition materials (HU + EN). Silicone is the default band, so it doesn't mark a variant. */
const MATERIALS: Record<string, string> = {
  bor: "leather", leather: "leather", titan: "titanium", titanium: "titanium", zafir: "sapphire", sapphire: "sapphire",
  fem: "metal", metal: "metal", milanoi: "metal", milanese: "metal", nylon: "nylon", textil: "nylon",
};

/** Words that end the model family in a title ("Garmin Venu 3 okosóra - fekete" → "venu 3"). */
const STOP = new Set([
  "okosora", "okosoras", "smartwatch", "smart", "watch", "ora", "sportora", "aktivitasmero", "gps",
  "with", "szijjal", "szij", "szilikon", "silicone", "leather", "bor", "kerettel", "bezel", "band",
  "es", "and", "edition", "ed", "mm", "multisport", "fitness", "tracker",
  "vezetek", "nelkuli", "fulhallgato", "fejhallgato", "headset", "bluetooth", "true", "wireless",
  "telefon", "okostelefon", "mobiltelefon", "laptop", "tablet", "with", "toltotokkal", "tokkal", "toltotok",
]);

/** Marketing words some shops put before the brand ("Eredeti Apple AirPods…" = "Original Apple…"). */
const MARKETING = new Set(["eredeti", "original", "genuine", "uj", "new", "gyari", "hivatalos", "official", "akcio", "akcios"]);

const BUNDLE = /\b(bundle|szett|csomag|kit)\b|\+/i;
/** Words after the model that make it a different model ("iPhone 18 Pro Max", "Galaxy S25 Ultra"). */
const MODEL_SUFFIX = new Set(["max", "plus", "ultra", "mini", "lite", "se", "fe", "air"]);
/** Product lines that name their brand ("iPhone" = Apple) when no brand is given. */
const LINE_BRAND: Record<string, string> = { iphone: "apple", ipad: "apple", airpods: "apple", macbook: "apple", galaxy: "samsung", pixel: "google" };

function storageOf(title: string): string | null {
  const sizes = [...fold(title).matchAll(/(\d{1,4})\s?(gb|tb)\b/g)].map((m) => Number(m[1]) * (m[2] === "tb" ? 1024 : 1));
  if (!sizes.length) return null;
  const gb = Math.max(...sizes);
  return gb >= 1024 && gb % 1024 === 0 ? `${gb / 1024}tb` : `${gb}gb`;
}
const PART_NUMBER = /\b[a-z0-9]{2,}(?:-[a-z0-9]{2,}){1,3}\b/gi;

function partNumbersOf(...fields: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const f of fields) {
    for (const m of (f ?? "").matchAll(PART_NUMBER)) {
      const v = m[0].toLowerCase();
      // Part numbers mix digits and dashes, e.g. Garmin "010-02784-01"; plain words like "e-ink" don't count.
      if (/\d/.test(v) && v.replace(/\D/g, "").length >= 5) out.add(v);
    }
  }
  return [...out];
}

function brandOf(p: ProductIdentity): string | null {
  const b = p.brand ? tokens(p.brand).join(" ") : null;
  return b || null;
}

export function productKey(p: ProductIdentity): ProductKey {
  const brand = brandOf(p);
  const brandTokens = new Set(brand ? brand.split(" ") : []);
  const titleTokens = tokens(p.title);
  // Skip marketing words, then the brand: it's usually first, but not always ("Eredeti Apple AirPods").
  let i = 0;
  while (i < titleTokens.length && MARKETING.has(titleTokens[i])) i++;
  const brandAt = titleTokens.slice(i, i + 4).findIndex((t) => brandTokens.has(t));
  if (brandAt >= 0) i += brandAt;
  while (i < titleTokens.length && brandTokens.has(titleTokens[i])) i++;
  // No brand known: titles start with it on most shops ("iPhone 18 Pro": Apple, and the line stays in the model).
  const lineBrand = !brand ? LINE_BRAND[titleTokens[i]] : undefined;
  const effectiveBrand = brand ?? lineBrand ?? (titleTokens.length > i + 1 ? titleTokens[i] : null);
  if (!brand && !lineBrand && effectiveBrand) i += 1;
  const family: string[] = [];
  for (; i < titleTokens.length && family.length < 3; i++) {
    const t = titleTokens[i];
    if (STOP.has(t) || COLORS[t] || /^\d{2,3}mm$/.test(t) || (/^\d{2,3}$/.test(t) && titleTokens[i + 1] === "mm")) break;
    if (partNumbersOf(t).length || /^\d+(gb|tb)$/.test(t)) break;
    family.push(t);
  }
  if (family.length === 3 && MODEL_SUFFIX.has(titleTokens[i])) family.push(titleTokens[i]);
  // "AirPods Pro fülhallgató (3. generáció)" / "3rd Gen" / "(3. Gen)" = "AirPods Pro 3".
  const gen = fold(p.title).match(/(\d{1,2})\s*\.?\s*(?:gen\b|gen\.|generacio|generation)|(\d{1,2})(?:st|nd|rd|th)\s+gen/);
  const genNo = gen ? (gen[1] ?? gen[2]) : null;
  if (genNo && family.length && !family.includes(genNo)) {
    // Drop a trailing token that was really the start of the generation phrase.
    while (family.length && /^(\d{1,2}(st|nd|rd|th)?|gen|generacio)$/.test(family[family.length - 1])) family.pop();
    family.push(genNo);
  }
  const size = `${p.size ?? ""} ${p.title}`.match(/(\d{2})\s?mm\b/i);
  const colors = [...new Set(tokens(`${p.color ?? ""} ${p.title}`).map((t) => COLORS[t]).filter((c): c is string => !!c))].sort();
  const materials = [...new Set(titleTokens.map((t) => MATERIALS[t]).filter((m): m is string => !!m))].sort();
  return {
    gtin: normalizeGtin(p.gtin),
    brand: effectiveBrand,
    family: family.length ? family.join(" ") : null,
    sizeMm: size ? Number(size[1]) : null,
    colors,
    storage: storageOf(p.title),
    materials,
    partNumbers: partNumbersOf(p.model, p.sku, p.title),
    bundle: BUNDLE.test(p.title),
  };
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Why two products are (likely) the same, or null when they're different products/variants. */
export function matchProducts(a: ProductIdentity, b: ProductIdentity): Exclude<MatchConfidence, "user_confirmed"> | null {
  const ka = productKey(a);
  const kb = productKey(b);
  if (ka.gtin && kb.gtin) return ka.gtin === kb.gtin ? "gtin" : null;
  if (!ka.brand || !kb.brand || ka.brand !== kb.brand) return null;
  if (ka.bundle !== kb.bundle) return null;
  if (ka.sizeMm != null && kb.sizeMm != null && ka.sizeMm !== kb.sizeMm) return null;
  if (ka.storage && kb.storage && ka.storage !== kb.storage) return null;
  if (ka.partNumbers.length && kb.partNumbers.length) {
    // Manufacturer part numbers encode the variant: overlap = same, disjoint = different.
    return ka.partNumbers.some((x) => kb.partNumbers.includes(x)) ? "model_variant" : null;
  }
  if (!ka.family || ka.family !== kb.family) return null;
  if (ka.colors.length && kb.colors.length && !sameSet(ka.colors, kb.colors)) return null;
  // A leather-band or titanium edition is a different variant from the standard one.
  if (!sameSet(ka.materials, kb.materials)) return null;
  return "model_variant";
}

/** Same brand + model family, whatever the variant: a sensible alternative to show. */
export function sameFamily(a: ProductIdentity, b: ProductIdentity): boolean {
  const ka = productKey(a);
  const kb = productKey(b);
  return !!ka.brand && ka.brand === kb.brand && !!ka.family && !!kb.family && (ka.family.startsWith(kb.family) || kb.family.startsWith(ka.family));
}
