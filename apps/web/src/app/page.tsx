import Link from "next/link";
import type { MissionSummary, MoneyHeadline } from "@lurk/shared";
import { listMissions } from "@/server/views";
import { ensureSeeded } from "@/server/seed";
import { guessCategory } from "@/server/pipeline/match";
import { RecChip, StateChip, PlaceholderBadge } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";
import { money, total } from "@/components/format";
import { InsightsPanel } from "@/components/insights-panel";
import { ProductTile } from "@/components/glyphs";

export const dynamic = "force-dynamic";

function Figure({ label, value, note, strong }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className="px-5 py-4 sm:px-6">
      <div className="label">{label}</div>
      <div className={`num mt-1 text-[28px] font-semibold leading-tight tracking-tight ${strong ? "text-[var(--blue)]" : ""}`}>{value}</div>
      <div className="mt-0.5 text-[13px] muted">{note}</div>
    </div>
  );
}

function Headline({ h, count }: { h: MoneyHeadline; count: number }) {
  return (
    <section className="glass grid divide-y divide-[var(--hairline)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      <Figure
        label="Planned"
        value={money(h.planned)}
        note={`${count} active mission${count === 1 ? "" : "s"}${h.plannedUnknownCount ? `, ${h.plannedUnknownCount} price unknown` : ""}`}
      />
      <Figure
        label="Recommended"
        value={total(h.recommended)}
        note={h.recommendedMissionCount ? `for ${h.recommendedMissionCount} mission${h.recommendedMissionCount === 1 ? "" : "s"} with a pick` : "no picks yet"}
        strong
      />
      <Figure label="On hold" value={money(h.onHold)} note={`deferred, not saved${h.onHoldUnknownCount ? ` · ${h.onHoldUnknownCount} unknown` : ""}`} />
    </section>
  );
}

function MissionCard({ m }: { m: MissionSummary }) {
  const researching = m.researchStatus === "researching";
  return (
    <Link href={`/missions/${m.id}`} className="glass glass-hover glass-md flex items-center gap-4 p-3 pr-5 sm:gap-5">
      <ProductTile imageUrl={m.capture.imageUrl} kind={guessCategory(m.capture.title)} />
      <div className="min-w-0 flex-1 py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <StateChip state={m.state} researchStatus={m.researchStatus} />
          {!researching && <RecChip type={m.recommendationType} />}
          {m.hasPlaceholderOffers && <PlaceholderBadge />}
        </div>
        <div className="mt-1.5 truncate text-[16px] font-semibold leading-snug">{m.capture.title}</div>
        <div className="truncate text-[14px] secondary">
          {m.capture.rawComment ? <>“{m.capture.rawComment.split("\n")[0]}”</> : <span className="muted">No reason given</span>}
        </div>
        <div className="num mt-0.5 text-[13px] sm:hidden">
          <b>{researching ? "…" : total(m.bestTotal)}</b> <span className="muted">· saved at {money(m.capture.price)}</span>
        </div>
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <div className="num text-[17px] font-semibold">{researching ? "…" : total(m.bestTotal)}</div>
        <div className="num text-[12px] muted">saved at {money(m.capture.price)}</div>
      </div>
    </Link>
  );
}

function Empty() {
  return (
    <div className="glass glass-md px-6 py-10 text-center">
      <div className="text-[17px] font-semibold">Nothing on your list yet</div>
      <p className="mx-auto mt-1 max-w-sm text-[15px] secondary">
        On any product page, click the Lurk button in your browser toolbar and say why you want it. We&apos;ll take it from there.
      </p>
    </div>
  );
}

export default function WishlistPage() {
  ensureSeeded();
  const { missions, headline } = listMissions();
  const open = missions.filter((m) => m.state !== "done");
  const closed = missions.filter((m) => m.state === "done");
  const active = missions.filter((m) => m.state === "active" || m.state === "needs_input").length;
  const researching = missions.some((m) => m.researchStatus === "researching");
  return (
    <main className="space-y-6">
      <AutoRefresh active={researching} />
      <div>
        <h1 className="text-[34px] font-bold leading-tight tracking-tight">Wishlist</h1>
        <p className="secondary">Things you might buy, and what your agent thinks you should do about them.</p>
      </div>
      <Headline h={headline} count={active} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="space-y-3">
          {open.length === 0 && <Empty />}
          {open.map((m) => (
            <MissionCard key={m.id} m={m} />
          ))}
          {closed.length > 0 && (
            <details className="group pt-2">
              <summary className="btn btn-plain btn-sm cursor-pointer list-none">Closed missions ({closed.length})</summary>
              <div className="mt-3 space-y-3 opacity-75">
                {closed.map((m) => (
                  <MissionCard key={m.id} m={m} />
                ))}
              </div>
            </details>
          )}
        </section>
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <InsightsPanel />
        </aside>
      </div>
    </main>
  );
}
