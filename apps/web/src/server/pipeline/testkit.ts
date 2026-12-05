import { deliveredTotal, huf } from "@lurk/shared";
import type { OfferWithLatestObservation } from "../providers/types";
import type { Classified } from "./match";

/** Test helper: build an offer. */
export function offer(over: Partial<Omit<OfferWithLatestObservation, "price" | "shipping" | "total">> & { id: string; price?: number; ship?: number | null }): OfferWithLatestObservation {
  const price = huf(over.price ?? 10000);
  const shipping = over.ship === undefined ? huf(0) : over.ship === null ? null : huf(over.ship);
  return {
    title: over.id,
    brand: null,
    model: null,
    gtin: null,
    category: "screwdriver",
    capabilities: [],
    specs: {},
    retailer: "R",
    url: `https://example.invalid/${over.id}`,
    condition: "new",
    source: "placeholder",
    imageUrl: null,
    notes: null,
    inStock: true,
    observedAt: "2026-12-05T00:00:00Z",
    observationSource: "placeholder",
    ...(({ price: _p, ship: _s, ...rest }) => rest)(over),
    price,
    shipping,
    total: deliveredTotal(price, shipping),
  };
}

export function cls(o: OfferWithLatestObservation, extra: Partial<Classified> = {}): Classified {
  return { offer: o, exact: false, fit: "verified", unverified: [], failed: [], ...extra };
}
