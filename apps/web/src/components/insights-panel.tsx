import Link from "next/link";
import { listInsights } from "@/server/insights";
import { Chip, SourceBadges } from "./badges";
import { money, total } from "./format";
import { InsightButtons, ReanalyzeButton } from "./insight-controls";

const TYPE_LABEL: Record<string, string> = {
  overlap: "One buy, several needs",
  duplicate: "Saved twice",
  priority: "Priority",
  conflict: "Conflict",
  shipping_combo: "Ship together",
};

/** Cross-mission insights (architecture §10). Only verified insights are shown. */
export function InsightsPanel() {
  const insights = listInsights({ includeAccepted: true });
  return (
    <section className="glass p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-[19px] font-semibold tracking-tight">Insights</h2>
        <ReanalyzeButton />
      </div>
      {insights.length === 0 && <p className="mt-1 text-[14px] secondary">When two or more missions overlap, your agent shows how to combine them here.</p>}
      <div className="mt-3 space-y-4">
        {insights.map((i) => (
          <article key={i.id} className="space-y-3 border-t border-[var(--hairline)] pt-4 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone="blue">{TYPE_LABEL[i.type] ?? i.type}</Chip>
              <Chip tone="green" title="Code checked that the offer covers every must-have of every mission.">
                Verified
              </Chip>
              {i.status === "accepted" && <Chip tone="green">Plan accepted</Chip>}
            </div>
            <p className="text-[15px] leading-snug">{i.rationale}</p>
            <ul className="space-y-1 text-[14px]">
              {i.missionIds.map((id, k) => (
                <li key={id} className="flex gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ink-3)]" />
                  <Link className="link truncate" href={`/missions/${id}`}>
                    {i.missionTitles[k]}
                  </Link>
                </li>
              ))}
            </ul>
            {i.offer && (
              <div className="glass glass-thin glass-sm p-3">
                <div className="flex flex-wrap gap-1">
                  <SourceBadges source={i.offer.source} observationSource={i.offer.observationSource} />
                </div>
                <div className="mt-1 text-[14px] font-semibold leading-snug">{i.offer.title}</div>
                <div className="text-[13px] secondary">
                  <span className="num font-semibold text-[var(--ink)]">{total(i.offer.total)}</span> · {i.offer.retailer} ·{" "}
                  <a className="link" href={i.offer.url} target="_blank" rel="noreferrer">
                    View offer
                  </a>
                </div>
              </div>
            )}
            {i.money && (
              <div>
                <div className="label">{i.money.label}</div>
                {i.money.difference ? (
                  <>
                    <div className={`num text-[26px] font-semibold tracking-tight ${i.money.label === "Potential saving" ? "text-[var(--green)]" : ""}`}>
                      {money(i.money.difference)}
                    </div>
                    <div className="num text-[12px] muted">
                      {money(i.money.missionsTotal.known)} saved prices − {money(i.money.bundleTotal.known)} bundle
                    </div>
                  </>
                ) : (
                  <div className="text-[13px] secondary">
                    Incomplete: {money(i.money.missionsTotal.known)} vs {total(i.money.bundleTotal)}, missing {i.money.missing.join(", ")}
                  </div>
                )}
                {i.money.label !== "Potential saving" && <p className="mt-1 text-[12px] muted">Only a saving if you meant to buy all of them.</p>}
              </div>
            )}
            <p className="text-[12px] muted">{i.assumption}</p>
            {i.status === "open" && <InsightButtons id={i.id} question={i.confirmQuestion} answer={i.answer} canAccept={!!i.offer} />}
          </article>
        ))}
      </div>
    </section>
  );
}
