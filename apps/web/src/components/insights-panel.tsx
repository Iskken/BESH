import Link from "next/link";
import { listInsights } from "@/server/insights";
import { SourceBadges } from "./badges";
import { money, total } from "./format";
import { InsightButtons, ReanalyzeButton } from "./insight-controls";

const TYPE_LABEL: Record<string, string> = {
  overlap: "One purchase covers several items",
  duplicate: "You saved this twice",
  priority: "Priority",
  conflict: "These conflict",
  shipping_combo: "Ship these together",
};

/** Cross-mission insights (architecture §10). Only verified insights are shown. */
export async function InsightsPanel() {
  const insights = await listInsights({ includeAccepted: true });
  if (insights.length === 0) return null;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[22px] font-bold tracking-[-0.01em]">Overlaps</h2>
        <ReanalyzeButton />
      </div>
      <div className="rows mt-3 border-y border-[var(--line)]">
        {insights.map((i) => (
          <article key={i.id} className="grid gap-x-10 gap-y-4 py-5 md:grid-cols-[minmax(0,1fr)_280px]">
            <div className="space-y-2">
              <h3 className="text-[17px] font-semibold">
                {TYPE_LABEL[i.type] ?? i.type}
                {i.status === "accepted" && <span className="status status-moss ml-3 align-middle">Plan accepted</span>}
              </h3>
              <p className="max-w-[65ch] secondary">{i.rationale}</p>
              <p className="text-[14px]">
                {i.missionIds.map((id, k) => (
                  <span key={id}>
                    {k > 0 && <span className="muted"> + </span>}
                    <Link className="link" href={`/missions/${id}`}>
                      {i.missionTitles[k]}
                    </Link>
                  </span>
                ))}
              </p>
              {i.offer && (
                <p className="text-[14px]">
                  <span className="muted">Instead: </span>
                  <a className="link" href={i.offer.url} target="_blank" rel="noreferrer">
                    {i.offer.title}
                  </a>{" "}
                  <span className="num font-semibold">{total(i.offer.total)}</span> <span className="muted">at {i.offer.retailer}</span>{" "}
                  <SourceBadges source={i.offer.source} observationSource={i.offer.observationSource} />
                </p>
              )}
              <p className="text-[13px] muted">{i.assumption}</p>
            </div>
            <div className="space-y-3">
              {i.money && (
                <div>
                  <div className="label">{i.money.label}</div>
                  {i.money.difference ? (
                    <>
                      <div className="num text-[22px] font-bold">
                        <span className={i.money.label === "Potential saving" ? "marker" : ""}>{money(i.money.difference)}</span>
                      </div>
                      <div className="num text-[13px] muted">
                        {money(i.money.missionsTotal.known)} separately, {money(i.money.bundleTotal.known)} combined
                      </div>
                    </>
                  ) : (
                    <div className="text-[13px] secondary">
                      Can&apos;t compare yet: {total(i.money.bundleTotal)}, missing {i.money.missing.join(", ")}
                    </div>
                  )}
                  {i.money.label !== "Potential saving" && <p className="mt-1 text-[13px] muted">Only a saving if you meant to buy all of them.</p>}
                </div>
              )}
              {i.status === "open" && <InsightButtons id={i.id} question={i.confirmQuestion} answer={i.answer} canAccept={!!i.offer} />}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
