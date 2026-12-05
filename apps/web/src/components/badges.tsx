import type { OfferSource } from "@lurk/shared";
import { REC_LABEL, STATE_LABEL } from "./format";

type Tone = "neutral" | "blue" | "green" | "orange" | "red";

export function Chip({ children, tone = "neutral", title, dot, pulse }: { children: React.ReactNode; tone?: Tone; title?: string; dot?: boolean; pulse?: boolean }) {
  const cls = tone === "neutral" ? "chip" : `chip chip-${tone}`;
  return (
    <span title={title} className={`${cls}${dot ? " chip-dot" : ""}${pulse ? " chip-pulse" : ""}`}>
      {children}
    </span>
  );
}

/** Loud badge on every placeholder offer (not real data). */
export function PlaceholderBadge() {
  return (
    <span className="badge-placeholder" title="Generated overnight as a stand-in. Not a real product, shop or price.">
      PLACEHOLDER DATA
    </span>
  );
}

/** Disclosure badges for the offer's data source (architecture §12). */
export function SourceBadges({ source, observationSource }: { source: OfferSource; observationSource: OfferSource }) {
  const demoBadges = (process.env.NEXT_PUBLIC_DEMO_BADGES ?? process.env.DEMO_BADGES ?? "on") !== "off";
  return (
    <>
      {source === "placeholder" && <PlaceholderBadge />}
      {source === "manual_snapshot" && demoBadges && <Chip title="Copied by hand from the shop's page; no live research adapter.">Demo data</Chip>}
      {observationSource === "simulated" && (
        <Chip tone="orange" title="Changed with the admin 'simulate price change' button.">
          Simulated price
        </Chip>
      )}
    </>
  );
}

const REC_TONE: Record<string, Tone> = { buy: "green", substitute: "blue", wait: "neutral", consolidate: "blue", skip: "neutral", clarify: "orange" };

export function RecChip({ type }: { type: string | null }) {
  if (!type) return null;
  return <Chip tone={REC_TONE[type] ?? "neutral"}>{REC_LABEL[type] ?? type}</Chip>;
}

export function StateChip({ state, researchStatus }: { state: string; researchStatus: string }) {
  if (researchStatus === "researching")
    return (
      <Chip tone="blue" dot pulse>
        Researching
      </Chip>
    );
  if (researchStatus === "failed") return <Chip tone="red" dot>Research failed</Chip>;
  if (state === "needs_input") return <Chip tone="orange" dot>Needs you</Chip>;
  if (state === "active") return null;
  return <Chip>{STATE_LABEL[state] ?? state}</Chip>;
}
