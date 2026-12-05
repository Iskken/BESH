import type { OfferSource } from "@lurk/shared";
import { REC_LABEL, STATE_LABEL } from "./format";

export function Chip({ children, tone = "stone", title }: { children: React.ReactNode; tone?: "stone" | "green" | "amber" | "red" | "blue" | "violet"; title?: string }) {
  const tones = {
    stone: "bg-stone-100 text-stone-700 ring-stone-200",
    green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    amber: "bg-amber-50 text-amber-800 ring-amber-200",
    red: "bg-red-50 text-red-700 ring-red-200",
    blue: "bg-sky-50 text-sky-800 ring-sky-200",
    violet: "bg-violet-50 text-violet-800 ring-violet-200",
  };
  return (
    <span title={title} className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}>
      {children}
    </span>
  );
}

/** Loud badge on every placeholder offer (not real data). */
export function PlaceholderBadge() {
  return (
    <span title="Generated overnight as a stand-in. Not a real product, retailer or price." className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-red-600 text-white">
      Placeholder data
    </span>
  );
}

/** Small disclosure badges for the offer's data source (architecture §12). */
export function SourceBadges({ source, observationSource }: { source: OfferSource; observationSource: OfferSource }) {
  const demoBadges = (process.env.NEXT_PUBLIC_DEMO_BADGES ?? process.env.DEMO_BADGES ?? "on") !== "off";
  return (
    <>
      {source === "placeholder" && <PlaceholderBadge />}
      {source === "manual_snapshot" && demoBadges && <Chip title="Collected manually from the retailer page; no live research adapter.">demo data · manual snapshot</Chip>}
      {observationSource === "simulated" && <Chip tone="violet" title="This price was changed with the admin 'simulate price change' button.">simulated price</Chip>}
    </>
  );
}

export function RecChip({ type }: { type: string | null }) {
  if (!type) return <Chip>Researching…</Chip>;
  const tone = ({ buy: "green", substitute: "blue", wait: "stone", consolidate: "violet", skip: "stone", clarify: "amber" } as const)[type as "buy"] ?? "stone";
  return <Chip tone={tone}>{REC_LABEL[type] ?? type}</Chip>;
}

export function StateChip({ state, researchStatus }: { state: string; researchStatus: string }) {
  if (researchStatus === "researching") return <Chip tone="blue">Researching…</Chip>;
  if (researchStatus === "failed") return <Chip tone="red">Research failed</Chip>;
  const tone = state === "needs_input" ? "amber" : "stone";
  return <Chip tone={tone}>{STATE_LABEL[state] ?? state}</Chip>;
}
