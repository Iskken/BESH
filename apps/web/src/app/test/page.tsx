import Link from "next/link";
import { huf } from "@lurk/shared";
import { AutoRefresh } from "@/components/auto-refresh";
import { Status } from "@/components/badges";
import { money, observed } from "@/components/format";
import { labMissions, labView, type LabStore } from "@/server/test-lab";
import { offerProviderName } from "@/server/providers";
import { RecheckButton, StoreCheckPanel, TrackForm } from "./test-controls";
import { SUPPORTED_STORES } from "@/server/live/stores";

export const dynamic = "force-dynamic";

const ft = (n: number | null) => (n == null ? "—" : money(huf(n)));
const ROLE = { original: "Your page", exact: "Same product", alternative: "Alternative" } as const;
const MATCH: Record<string, string> = { gtin: "same barcode", model_variant: "likely same (confirm)", user_confirmed: "you confirmed" };

function StoreRow({ s }: { s: LabStore }) {
  const last = s.observations.at(-1);
  return (
    <details className="group py-3">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] gap-x-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2">
            <a href={s.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
              {s.store}
            </a>
            <span className="text-[13px] muted">
              {ROLE[s.role]}
              {s.matchConfidence ? ` · ${MATCH[s.matchConfidence] ?? s.matchConfidence}` : ""}
            </span>
            {s.status !== "ok" && (
              <Status tone={s.status === "broken" ? "red" : "rust"} title={s.lastError ?? undefined}>
                {s.status} ({s.failCount} failed)
              </Status>
            )}
          </div>
          <div className="truncate text-[13px] muted" title={s.title}>
            {s.title}
          </div>
        </div>
        <div className="text-right">
          <div className="num font-semibold">{last ? ft(last.price) : <span className="muted">no price yet</span>}</div>
          <div className="num text-[13px] muted">
            {last?.shipping == null ? "shipping unknown" : last.shipping === 0 ? "free shipping" : `+ ${ft(last.shipping)} ship.`} ·{" "}
            {s.observations.length} {s.observations.length === 1 ? "reading" : "readings"} ▾
          </div>
        </div>
      </summary>
      <div className="mt-2 rounded-md border border-[var(--line)] p-3 text-[13px]">
        <div className="muted">
          Last checked {s.lastCheckedAt ? observed(s.lastCheckedAt) : "never"} · next check {observed(s.nextCheckAt)}
          {s.lastError ? ` · last error: ${s.lastError}` : ""}
        </div>
        <table className="num mt-2 w-full">
          <thead>
            <tr className="text-left muted">
              <th className="font-normal">Seen</th>
              <th className="font-normal">Price</th>
              <th className="font-normal">Shipping</th>
              <th className="font-normal">Stock</th>
              <th className="font-normal">Source</th>
            </tr>
          </thead>
          <tbody>
            {s.observations.map((o, i) => (
              <tr key={i}>
                <td>{observed(o.at)}</td>
                <td>{ft(o.price)}</td>
                <td>{o.shipping == null ? "unknown" : ft(o.shipping)}</td>
                <td>{o.inStock == null ? "unknown" : o.inStock ? "in stock" : "out of stock"}</td>
                <td>{o.source}</td>
              </tr>
            ))}
            {!s.observations.length && (
              <tr>
                <td colSpan={5} className="muted">
                  No price read from this page yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="mt-2 muted">A new reading is stored only when the price, shipping or stock changes (or after 24 h). Failed checks never store a price.</p>
      </div>
    </details>
  );
}

export default async function TestPage({ searchParams }: { searchParams: Promise<{ m?: string; note?: string }> }) {
  const { m, note } = await searchParams;
  const [recent, view] = await Promise.all([labMissions(), m ? labView(m) : Promise.resolve(null)]);
  const live = offerProviderName() === "live";
  const researching = view?.researchStatus === "researching";

  return (
    <main className="space-y-8">
      <AutoRefresh active={researching} ms={2000} />
      <header>
        <h1 className="text-[30px] font-bold tracking-[-0.02em]">Live search test</h1>
        <p className="mt-1 max-w-[70ch] secondary">
          Paste any product link: a supported Hungarian store&apos;s page is read and tracked itself; any other page (Facebook Marketplace, Amazon, Alza…)
          is only used for the product&apos;s name. Either way the server searches Google Shopping (SerpApi) for the product at the supported stores, reads each
          store&apos;s own page for the price, and keeps tracking them.
        </p>
        {!live && (
          <p className="mt-2 text-[14px] text-[var(--red)]">OFFER_PROVIDER isn&apos;t &quot;live&quot;: the search below uses the offline fixture catalog, not real stores.</p>
        )}
      </header>

      <section className="panel p-6">
        <TrackForm stores={SUPPORTED_STORES.map(({ host, name, sample }) => ({ host, name, sample }))} />
      </section>

      <section>
        <h3 className="text-[17px] font-semibold">Supported stores</h3>
        <p className="mb-2 text-[13px] muted">
          Lurk only reads pages from these {SUPPORTED_STORES.length} Hungarian stores: each allows our bot and publishes a structured price. Others found on Google
          Shopping are listed with their Google price, marked as unconfirmed.
        </p>
        <StoreCheckPanel />
      </section>

      {m && !view && <p className="text-[var(--red)]">No mission {m}.</p>}

      {view && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-[22px] font-bold leading-snug">{view.title}</h2>
              <p className="num mt-1 text-[14px] secondary">
                Saved at <b>{ft(view.savedPrice)}</b> from{" "}
                <a className="link" href={view.savedUrl} target="_blank" rel="noreferrer">
                  the store page
                </a>{" "}
                on {observed(view.createdAt)} · last search {view.liveSearchedAt ? observed(view.liveSearchedAt) : "not yet"}
              </p>
              {view.comment && <p className="mt-1 text-[14px]">“{view.comment}”</p>}
            </div>
            <div className="flex items-center gap-4">
              {researching ? (
                <Status tone="cobalt" live>
                  Searching stores… (~30 s)
                </Status>
              ) : (
                <RecheckButton id={view.missionId} />
              )}
              <Link className="act text-[14px]" href={`/missions/${view.missionId}`}>
                Mission page →
              </Link>
            </div>
          </div>

          {note && <p className="rounded-md border border-[var(--line)] px-3 py-2 text-[14px]">{note}</p>}
          {!view.stores.some((s) => s.role === "original") && (
            <p className="text-[13px] muted">
              The link you pasted isn&apos;t tracked itself (not a supported store page with a readable price); it was only used to find the product.
            </p>
          )}
          {view.recommendation && (
            <p className="text-[14px]">
              <span className="muted">Recommendation:</span> <b>{view.recommendation.type}</b> — {view.recommendation.headline}
            </p>
          )}

          <div>
            <h3 className="text-[17px] font-semibold">
              Tracking {view.stores.length} {view.stores.length === 1 ? "store" : "stores"}
            </h3>
            <p className="text-[13px] muted">Prices come from each store&apos;s own page. Click a store for its price log.</p>
            <div className="rows mt-2 border-y border-[var(--line)]">
              {view.stores.map((s) => (
                <StoreRow key={s.offerId} s={s} />
              ))}
              {!view.stores.length && <p className="py-3 muted">{researching ? "Searching…" : "Nothing tracked yet."}</p>}
            </div>
          </div>

          {view.unverified.length > 0 && (
            <div>
              <h3 className="text-[17px] font-semibold">Found, but couldn&apos;t read the store page</h3>
              <ul className="mt-2 space-y-1 text-[14px]">
                {view.unverified.map((u) => (
                  <li key={u.url} className="flex justify-between gap-4">
                    <span className="min-w-0">
                      <a href={u.url} target="_blank" rel="noreferrer" className="hover:underline">
                        {u.store}
                      </a>{" "}
                      <span className="text-[13px] muted">({u.reason})</span>
                    </span>
                    <span className="num shrink-0 text-right">
                      {ft(u.serpPrice)} <span className="block text-[12px] muted">price from Google Shopping, not confirmed on the store page</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {recent.length > 0 && (
        <section>
          <h3 className="text-[17px] font-semibold">Recent</h3>
          <ul className="mt-2 space-y-1 text-[14px]">
            {recent.map((r) => (
              <li key={r.id} className="flex justify-between gap-4">
                <Link href={`/test?m=${r.id}`} className={`min-w-0 truncate hover:underline ${r.id === m ? "font-semibold" : ""}`}>
                  {r.title}
                </Link>
                <span className="shrink-0 text-[13px] muted">
                  {r.store} · {observed(r.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
