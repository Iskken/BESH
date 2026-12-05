/**
 * Controlled capability vocabulary (architecture §5.2). Extend it here only.
 * Offers and intents use the same tags so matching is deterministic.
 */
export const CAPABILITIES = [
  "power:electric",
  "power:manual",
  "power:cordless_drill",
  "use:furniture_assembly",
  "use:electronics_repair",
  "use:general_household",
  "use:drilling_wall",
  "bits:phillips",
  "bits:flat",
  "bits:torx",
  "bits:hex",
  "bits:pozidriv",
  "size:precision",
  "size:standard",
  "feature:torque_adjustable",
  "feature:usb_c",
  "feature:case_included",
  "gift:presentable",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/** Requirement keys whose values must come from the vocabulary. */
export const CAPABILITY_NAMESPACES = ["power", "use", "bits", "size", "feature", "gift"] as const;
export type CapabilityNamespace = (typeof CAPABILITY_NAMESPACES)[number];

export function isCapability(tag: string): tag is Capability {
  return (CAPABILITIES as readonly string[]).includes(tag);
}

export function isCapabilityNamespace(key: string): key is CapabilityNamespace {
  return (CAPABILITY_NAMESPACES as readonly string[]).includes(key);
}

/**
 * Normalise a requirement {key, value} to a capability tag, or null when the
 * key is not a capability namespace or the value is outside the vocabulary.
 * Accepts values with or without the namespace prefix ("electric" or "power:electric").
 */
export function toCapability(key: string, value: string): Capability | null {
  const k = key.trim().toLowerCase();
  if (!isCapabilityNamespace(k)) return null;
  let v = value.trim().toLowerCase();
  if (v.startsWith(`${k}:`)) v = v.slice(k.length + 1);
  const tag = `${k}:${v}`;
  return isCapability(tag) ? tag : null;
}

/** Offer categories used by the catalog. */
export const CATEGORIES = ["screwdriver", "drill", "tool_set", "bundle"] as const;
export type Category = (typeof CATEGORIES)[number];
