import { toCapability, type Capability } from "@lurk/shared";
import type { OfferWithLatestObservation } from "../providers/types";
import type { MatchConfidence } from "../live/identity";

/**
 * Hard filter + exact-match detection (architecture §6.3). Pure code, no LLM.
 */

export interface HardRequirement {
  key: string;
  value: string;
}

export interface CaptureIdentity {
  url?: string | null;
  canonicalUrl?: string | null;
  brand: string | null;
  model: string | null;
  gtin: string | null;
}

/**
 * Conflict table: a hard requirement → offer capabilities that rule the offer out
 * when the offer doesn't also have the required capability itself.
 */
export const CONFLICTS: Partial<Record<Capability, Capability[]>> = {
  "use:furniture_assembly": ["size:precision"],
  "use:drilling_wall": ["size:precision", "power:manual"],
  "use:electronics_repair": ["size:standard"],
  "power:electric": ["power:manual"],
  "power:cordless_drill": ["power:manual", "size:precision"],
  "power:manual": ["power:electric"],
  "size:precision": ["size:standard"],
  "size:standard": ["size:precision"],
};

/** Requirement keys that are checked against offer fields rather than capabilities. */
const FIELD_KEYS = new Set(["brand"]);

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const normGtin = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").replace(/^0+/, "");

/** Exact match: GTIN, or normalized brand + model, or the very same listing URL. */
export function isExactMatch(capture: CaptureIdentity, offer: Pick<OfferWithLatestObservation, "gtin" | "brand" | "model" | "url">): boolean {
  const cg = normGtin(capture.gtin);
  if (cg && cg === normGtin(offer.gtin)) return true;
  const cb = norm(capture.brand);
  const cm = norm(capture.model);
  if (cb && cm && cb === norm(offer.brand) && cm === norm(offer.model)) return true;
  const cu = capture.canonicalUrl ?? capture.url;
  if (cu && offer.url && cu === offer.url) return true;
  return false;
}

export type FitResult =
  | { fit: "verified"; unverified: []; failed: [] }
  | { fit: "unverified"; unverified: string[]; failed: [] }
  | { fit: "unsuitable"; unverified: string[]; failed: string[] };

/**
 * For each hard requirement: has the capability → pass; has a conflicting capability → exclude;
 * otherwise → unverified (can never be the primary of a buy).
 */
export function checkHardRequirements(
  offer: Pick<OfferWithLatestObservation, "capabilities" | "brand">,
  hard: HardRequirement[],
): FitResult {
  const caps = new Set(offer.capabilities);
  const unverified: string[] = [];
  const failed: string[] = [];
  for (const r of hard) {
    const label = `${r.key}:${r.value}`;
    if (FIELD_KEYS.has(r.key)) {
      if (!offer.brand) unverified.push(label);
      else if (norm(offer.brand) !== norm(r.value)) failed.push(label);
      continue;
    }
    const tag = toCapability(r.key, r.value);
    if (!tag) {
      unverified.push(label);
      continue;
    }
    if (caps.has(tag)) continue;
    const conflicts = CONFLICTS[tag] ?? [];
    if (conflicts.some((c) => caps.has(c))) failed.push(tag);
    else unverified.push(tag);
  }
  if (failed.length) return { fit: "unsuitable", unverified, failed };
  if (unverified.length) return { fit: "unverified", unverified, failed: [] };
  return { fit: "verified", unverified: [], failed: [] };
}

export interface Classified {
  offer: OfferWithLatestObservation;
  exact: boolean;
  fit: FitResult["fit"];
  unverified: string[];
  failed: string[];
  /** Live offers: why we think it's the same product. "model_variant" = likely, awaiting confirmation. */
  matchConfidence?: MatchConfidence | null;
}

/**
 * Classify candidates. Exact matches are grouped separately and kept even when unsuitable
 * (the UI explains why); unsuitable alternatives are dropped.
 */
export function classifyCandidates(
  capture: CaptureIdentity,
  offers: OfferWithLatestObservation[],
  hard: HardRequirement[],
  rejectedOfferIds: ReadonlySet<string> = new Set(),
): { exact: Classified[]; alternatives: Classified[] } {
  const exact: Classified[] = [];
  const alternatives: Classified[] = [];
  const seen = new Set<string>();
  for (const offer of offers) {
    if (seen.has(offer.id) || rejectedOfferIds.has(offer.id)) continue;
    seen.add(offer.id);
    const f = checkHardRequirements(offer, hard);
    // Live offers carry their identity verdict (GTIN / model+variant / user-confirmed) from discovery.
    const exactMatch = offer.matchConfidence !== undefined ? !!offer.matchConfidence : isExactMatch(capture, offer);
    const c: Classified = { offer, exact: exactMatch, fit: f.fit, unverified: f.unverified, failed: f.failed, matchConfidence: offer.matchConfidence };
    if (c.exact) exact.push(c);
    else if (c.fit !== "unsuitable") alternatives.push(c);
  }
  const byTotal = (a: Classified, b: Classified) => a.offer.total.known.amount - b.offer.total.known.amount;
  exact.sort(byTotal);
  alternatives.sort(byTotal);
  return { exact, alternatives };
}

/** Category for search: from an exact match, else from title keywords; null = all categories. */
export function guessCategory(title: string): string | null {
  const t = title.toLowerCase();
  if (/bundle|\bkit\b.*\bdrill|drill.*\+|szett.*fúr/.test(t)) return "bundle";
  if (/drill|fúró|fúrócsavarozó/.test(t)) return "drill";
  if (/screwdriver|csavarhúzó|bit set|bitkészlet/.test(t)) return "screwdriver";
  if (/tool ?set|tool ?kit|szerszám/.test(t)) return "tool_set";
  return null;
}

/** Which categories can satisfy a need that started from `category`. */
export function relatedCategories(category: string | null, capabilityTags: string[]): string[] | null {
  if (!category) return null;
  const wantsPower = capabilityTags.some((c) => c === "power:electric" || c === "power:cordless_drill" || c === "use:drilling_wall");
  switch (category) {
    case "screwdriver":
      return wantsPower ? ["screwdriver", "tool_set", "bundle", "drill"] : ["screwdriver", "tool_set", "bundle"];
    case "drill":
      return ["drill", "bundle"];
    case "tool_set":
      return ["tool_set", "screwdriver", "bundle"];
    default:
      return null;
  }
}
