import type { OfferSource } from "@lurk/shared";
import { REC_LABEL, STATE_LABEL } from "./format";

type Tone = "neutral" | "cobalt" | "moss" | "rust" | "red";

/** A dot and a word. */
export function Status({ children, tone = "neutral", title, live }: { children: React.ReactNode; tone?: Tone; title?: string; live?: boolean }) {
  return (
    <span title={title} className={`status${tone === "neutral" ? "" : ` status-${tone}`}${live ? " status-live" : ""}`}>
      {children}
    </span>
  );
}

/** Solid red tag on every placeholder offer (not real data). */
export function PlaceholderBadge() {
  return (
    <span className="placeholder-tag" title="Generated as a stand-in. Not a real product, shop or price.">
      Placeholder
    </span>
  );
}

/** Disclosure tags for the offer's data source (architecture §12). */
export function SourceBadges({ source, observationSource }: { source: OfferSource; observationSource: OfferSource }) {
  const demoBadges = (process.env.NEXT_PUBLIC_DEMO_BADGES ?? process.env.DEMO_BADGES ?? "on") !== "off";
  return (
    <>
      {source === "placeholder" && <PlaceholderBadge />}
      {source === "manual_snapshot" && demoBadges && (
        <span className="tag" title="Copied by hand from the shop's page; no live research adapter.">
          Demo data
        </span>
      )}
      {observationSource === "simulated" && (
        <span className="tag !text-[var(--rust)]" title="Changed with the admin 'simulate price change' button.">
          Simulated price
        </span>
      )}
    </>
  );
}

const REC_TONE: Record<string, Tone> = { buy: "moss", substitute: "cobalt", wait: "neutral", consolidate: "cobalt", skip: "neutral", clarify: "rust" };

/** What the agent recommends, or what state the mission is in: one word, never two. */
export function MissionStatus({ state, researchStatus, recType }: { state: string; researchStatus: string; recType: string | null }) {
  if (researchStatus === "researching")
    return (
      <Status tone="cobalt" live>
        Researching
      </Status>
    );
  if (researchStatus === "failed") return <Status tone="red">Research failed</Status>;
  if (state === "needs_input") return <Status tone="rust">Needs you</Status>;
  if (state !== "active") return <Status>{STATE_LABEL[state] ?? state}</Status>;
  if (!recType) return null;
  return <Status tone={REC_TONE[recType] ?? "neutral"}>{REC_LABEL[recType] ?? recType}</Status>;
}
