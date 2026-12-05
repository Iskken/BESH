import { fixtureProvider } from "./fixture";
import { liveProvider } from "./live";
import type { OfferProvider } from "./types";

/** OFFER_PROVIDER=live|fixture (default fixture, so tests and keyless setups never hit the network). */
export const offerProviderName = (): "live" | "fixture" => (process.env.OFFER_PROVIDER === "live" ? "live" : "fixture");

export function currentProvider(): OfferProvider {
  return offerProviderName() === "live" ? liveProvider : fixtureProvider;
}
