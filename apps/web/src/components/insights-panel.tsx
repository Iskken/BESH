import Link from "next/link";
import { listInsights } from "@/server/insights";
import { Chip, SourceBadges } from "./badges";
import { money, total } from "./format";
import { InsightButtons, ReanalyzeButton } from "./insight-controls";

/** Cross-mission insights (architecture §10). Only verified insights are shown. */
export function InsightsPanel() {
  const insights = listInsights({ includeAccepted: true });
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Insights</h2>
        <ReanalyzeButton />
      </div>
      {insights.length === 0 && (
        <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-500">When two or more missions overlap, Lurk suggests how to combine them here.</div>
      )}
      {insights.map((i) => (
        <div key={i.id} className="rounded-xl border border-violet-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="violet">{i.type.replace("_", " ")}</Chip>
            <Chip tone="green" title="Code checked that the offer covers every must-have of every mission.">verified</Chip>
            {i.status === "accepted" && <Chip tone="green">plan accepted</Chip>}
          </div>
          <ul className="mt-2 space-y-0.5 text-sm">
            {i.missionIds.map((id, k) => (
              <li key={id}>
                • <Link className="underline" href={`/missions/${id}`}>{i.missionTitles[k]}</Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-stone-700">{i.rationale}</p>
          {i.offer && (
            <div className="mt-2 rounded-lg bg-stone-50 p-2 text-sm">
              <div className="flex flex-wrap gap-1">
                <SourceBadges source={i.offer.source} observationSource={i.offer.observationSource} />
              </div>
              <div className="font-medium">{i.offer.title}</div>
              <div className="text-stone-600">
                {total(i.offer.total)} · {i.offer.retailer} ·{" "}
                <a className="underline" href={i.offer.url} target="_blank" rel="noreferrer">view</a>
              </div>
            </div>
          )}
          {i.money && (
            <div className="mt-2 text-sm">
              <span className="font-semibold">{i.money.label}: </span>
              {i.money.difference ? (
                <span>
                  {money(i.money.difference)} <span className="text-stone-500">({money(i.money.missionsTotal.known)} saved prices − {money(i.money.bundleTotal.known)} bundle)</span>
                </span>
              ) : (
                <span className="text-stone-600">
                  incomplete — known: {money(i.money.missionsTotal.known)} vs {total(i.money.bundleTotal)}; missing {i.money.missing.join(", ")}
                </span>
              )}
              {i.money.label !== "Potential saving" && <p className="text-xs text-stone-500">Not a saving unless you planned to buy all of them.</p>}
            </div>
          )}
          <p className="mt-2 text-xs text-stone-500">{i.assumption}</p>
          {i.status === "open" && <InsightButtons id={i.id} question={i.confirmQuestion} answer={i.answer} canAccept={!!i.offer} />}
        </div>
      ))}
    </div>
  );
}
