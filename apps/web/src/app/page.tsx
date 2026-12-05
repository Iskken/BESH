import Link from "next/link";
import type { MissionSummary, MoneyHeadline } from "@lurk/shared";
import { listMissions } from "@/server/views";
import { listInsights } from "@/server/insights";
import { ensureSeeded } from "@/server/seed";
import { guessCategory } from "@/server/pipeline/match";
import { MissionStatus } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";
import { money, total } from "@/components/format";
import { InsightsPanel } from "@/components/insights-panel";
import { ReanalyzeButton } from "@/components/insight-controls";
import { ProductTile } from "@/components/glyphs";

export const dynamic = "force-dynamic";

function Summary({ h }: { h: MoneyHeadline }) {
  const items = [
    { label: "Planned", value: money(h.planned), note: h.plannedUnknownCount ? `${h.plannedUnknownCount} price unknown` : null },
    { label: "Recommended", value: total(h.recommended), note: null },
    { label: "On hold", value: money(h.onHold), note: "deferred, not saved" },
  ];
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-1 text-[15px]">
      {items.map((i) => (
        <div key={i.label} className="flex items-baseline gap-2">
          <dt className="muted">{i.label}</dt>
          <dd className="num font-semibold">
            {i.value}
            {i.note && <span className="ml-1.5 text-[13px] font-normal muted">{i.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Row({ m }: { m: MissionSummary }) {
  const researching = m.researchStatus === "researching";
  return (
    <li>
      <Link href={`/missions/${m.id}`} className="-mx-3 flex items-center gap-4 rounded-[10px] px-3 py-3.5 transition-colors hover:bg-[var(--sunken)]">
        <ProductTile imageUrl={m.capture.imageUrl} kind={guessCategory(m.capture.title)} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{m.capture.title}</div>
          <div className="truncate text-[14px] muted">{m.capture.rawComment ? m.capture.rawComment.split("\n")[0] : "No reason given"}</div>
        </div>
        <div className="hidden w-40 shrink-0 sm:block">
          <MissionStatus state={m.state} researchStatus={m.researchStatus} recType={m.recommendationType} />
        </div>
        <div className="w-28 shrink-0 text-right">
          <div className="num font-semibold">{researching ? "…" : total(m.bestTotal)}</div>
          <div className="num text-[13px] muted">was {money(m.capture.price)}</div>
        </div>
      </Link>
    </li>
  );
}

export default async function WishlistPage() {
  await ensureSeeded();
  const { missions, headline } = await listMissions();
  const open = missions.filter((m) => m.state !== "done");
  const closed = missions.filter((m) => m.state === "done");
  const researching = missions.some((m) => m.researchStatus === "researching");
  const hasInsights = (await listInsights({ includeAccepted: true })).length > 0;
  return (
    <main>
      <AutoRefresh active={researching} />
      <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em]">Wishlist</h1>
      {missions.length > 0 && (
        <div className="mt-2">
          <Summary h={headline} />
        </div>
      )}

      {open.length === 0 ? (
        <p className="mt-10 max-w-[52ch] text-[17px] leading-relaxed secondary">
          Nothing saved yet. On any product page, click <b className="text-[var(--ink)]">lurk.</b> in your browser toolbar and say why you want it. Your agent
          compares offers and tells you whether to buy, wait or pick something else.
        </p>
      ) : (
        <ul className="rows mt-8 border-y border-[var(--line)]">
          {open.map((m) => (
            <Row key={m.id} m={m} />
          ))}
        </ul>
      )}

      {hasInsights ? (
        <section className="mt-12">
          <InsightsPanel />
        </section>
      ) : (
        open.length > 1 && (
          <p className="mt-4 text-[14px] muted">
            No overlaps between your items. <ReanalyzeButton />
          </p>
        )
      )}

      {closed.length > 0 && (
        <details className="mt-12">
          <summary className="act cursor-pointer list-none">Closed ({closed.length})</summary>
          <ul className="rows mt-3 border-y border-[var(--line)] opacity-70">
            {closed.map((m) => (
              <Row key={m.id} m={m} />
            ))}
          </ul>
        </details>
      )}
    </main>
  );
}
