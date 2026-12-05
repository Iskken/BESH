/** The six comments from product spec §7.2 / architecture §7.4, used by eval:intent and tests. */
export const SPEC_COMMENTS = [
  "I don't have a screwdriver. It would be useful.",
  "This Xiaomi kit is so cool, and it's electric.",
  "I just liked it and wanted it.",
  "My friend's birthday is soon; this would be useful.",
  "I urgently need to assemble a wardrobe, but this is expensive.",
  "Any screwdriver set would be useful at home.",
] as const;

export const DEMO_PRODUCT = {
  url: "https://example.invalid/ph_001",
  title: "Xiaomi Mi 16-in-1 Electric Precision Screwdriver",
  brand: "Xiaomi",
  model: "Mi 16-in-1 Electric Precision",
};
