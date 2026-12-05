import type { Money, OfferSource, Total } from "@lurk/shared";
import type { MatchConfidence } from "../live/identity";

export interface OfferQuery {
  category?: string | null;
  /** Restrict to these categories (overrides `category`). */
  categories?: string[];
  capabilities?: string[]; // from intent requirements
  text?: string; // product title / brand / model
  gtin?: string | null;
  /** LiveProvider: search for (and return what is tracked by) this mission. */
  missionId?: string;
}

export interface OfferWithLatestObservation {
  id: string;
  title: string;
  brand: string | null;
  model: string | null;
  gtin: string | null;
  category: string;
  capabilities: string[];
  specs: Record<string, unknown>;
  retailer: string;
  url: string;
  condition: string;
  source: OfferSource;
  imageUrl: string | null;
  notes: string | null;
  price: Money;
  shipping: Money | null;
  inStock: boolean | null;
  observedAt: string;
  observationSource: OfferSource;
  total: Total;
  /** LiveProvider only: set when the offer is tracked as the same product (exact or likely); null = alternative. */
  matchConfidence?: MatchConfidence | null;
}

export interface OfferProvider {
  name: string;
  search(q: OfferQuery): Promise<OfferWithLatestObservation[]>;
  getOffer(id: string): Promise<OfferWithLatestObservation | null>;
}
