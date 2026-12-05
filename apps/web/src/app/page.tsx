import Link from "next/link";
import type { MissionSummary, MoneyHeadline } from "@lurk/shared";
import { listMissions } from "@/server/views";
import { ensureSeeded } from "@/server/seed";
import { RecChip, StateChip, PlaceholderBadge } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";
import { money, total } from "@/components/format";
import { InsightsPanel } from "@/components/insights-panel";

export const dynamic = "force-dynamic";

function Headline({ h }: { h: MoneyHeadline }) {
  const cell = (label: string, value: string, note?: string) => (
    <div className="rounded-xl border border-stone-200 bg-white px-4 py-3">
      <div className="text-xs font-medium uppercase tracking-wide text-stone-500">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      {note && <div className="text-xs text-stone-500">{note}</div>}
    </div>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {cell("Planned", money(h.planned), h.plannedUnknownCount ? `+ ${h.plannedUnknownCount} unknown` : "sum of saved prices")}
      {cell("Recommended", total(h.recommended), `${h.recommendedMissionCount} mission${h.recommendedMissionCount === 1 ? "" : "s"} with a recommended offer`)}
      {cell("On hold (deferred, not saved)", money(h.onHold), h.onHoldUnknownCount ? `+ ${h.onHoldUnknownCount} unknown` : "missions we suggest waiting on")}
    </div>
  );
}

function MissionCard({ m }: { m: MissionSummary }) {
  return (
    <Link href={`/missions/${m.id}`} className="flex gap-4 rounded-xl border border-stone-200 bg-white p-4 transition hover:border-stone-400">
      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-stone-100">
        {m.capture.imageUrl && <img src={m.capture.imageUrl} alt="" className="h-full w-full object-cover" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <StateChip state={m.state} researchStatus={m.researchStatus} />
          {m.researchStatus !== "researching" && <RecChip type={m.recommendationType} />}
          {m.hasPlaceholderOffers && <PlaceholderBadge />}
        </div>
        <div className="mt-1 truncate font-semibold">{m.capture.title}</div>
        {m.capture.rawComment ? (
          <div className="truncate text-sm italic text-stone-600">“{m.capture.rawComment.split("\n")[0]}”</div>
        ) : (
          <div className="text-sm text-stone-400">No reason given</div>
        )}
        <div className="mt-1 text-sm text-stone-700">
          Saved at {money(m.capture.price)} · best known total: <span className="font-medium">{total(m.bestTotal)}</span>
        </div>
      </div>
    </Link>
  );
}

export default function WishlistPage() {
  ensureSeeded();
  const { missions, headline } = listMissions();
  const open = missions.filter((m) => m.state !== "done");
  const closed = missions.filter((m) => m.state === "done");
  const researching = missions.some((m) => m.researchStatus === "researching");
  return (
    <main className="space-y-6">
      <AutoRefresh active={researching} />
      <Headline h={headline} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Your missions</h2>
          {open.length === 0 && (
            <div className="rounded-xl border border-dashed border-stone-300 p-8 text-center text-stone-500">
              Nothing saved yet. Open a product page and click the <b>lurk.</b> extension.
            </div>
          )}
          {open.map((m) => (
            <MissionCard key={m.id} m={m} />
          ))}
          {closed.length > 0 && (
            <details className="pt-2">
              <summary className="cursor-pointer text-sm text-stone-500">Closed ({closed.length})</summary>
              <div className="mt-3 space-y-3 opacity-70">
                {closed.map((m) => (
                  <MissionCard key={m.id} m={m} />
                ))}
              </div>
            </details>
          )}
        </section>
        <aside>
          <InsightsPanel />
        </aside>
      </div>
    </main>
  );
}
