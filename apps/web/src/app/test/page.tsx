import { huf } from "@lurk/shared";
import { AutoRefresh } from "@/components/auto-refresh";
import { Status } from "@/components/badges";
import { money, observed } from "@/components/format";
import { labView, type LabStore } from "@/server/test-lab";
import { SUPPORTED_STORES } from "@/server/live/stores";
import { FindForm, RecheckButton, StartTracking } from "./test-controls";

export const dynamic = "force-dynamic";

const ft = (n: number | null | undefined) => (n == null ? "—" : money(huf(n)));
const MATCH: Record<string, string> = { gtin: "Same product", model_variant: "Same product (likely)", user_confirmed: "Same product" };

function StoreRow({ s, tracking }: { s: LabStore; tracking: boolean }) {
  const last = s.observations.at(-1);
  const label = s.role === "original" ? "Your link" : s.role === "exact" ? (MATCH[s.matchConfidence ?? ""] ?? "Same product") : "Alternative";
  const head = (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2">
          <a href={s.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
            {s.store}
          </a>
          <span className="text-[13px] muted">{label}</span>
          {s.status !== "ok" && (
            <Status tone={s.status === "broken" ? "red" : "rust"} title={s.lastError ?? undefined}>
              {s.status === "broken" ? "Page broken" : "Couldn't check"}
            </Status>
          )}
        </div>
        <div className="truncate text-[13px] muted" title={s.title}>
          {s.title}
        </div>
      </div>
      <div className="text-right">
        <div className="num font-semibold">{ft(last?.price)}</div>
        <div className="num text-[13px] muted">{last?.shipping == null ? "+ shipping unknown" : last.shipping === 0 ? "free shipping" : `+ ${ft(last.shipping)} shipping`}</div>
      </div>
    </div>
  );
  if (!tracking) return <li className="py-3">{head}</li>;
  return (
    <li className="py-3">
      <details>
        <summary className="cursor-pointer list-none">{head}</summary>
        <table className="num mt-2 w-full text-[13px]">
          <tbody>
            {s.observations.map((o, i) => (
              <tr key={i}>
                <td className="muted">{observed(o.at)}</td>
                <td>{ft(o.price)}</td>
                <td className="muted">{o.shipping == null ? "shipping unknown" : `${ft(o.shipping)} shipping`}</td>
                <td className="muted">{o.inStock == null ? "" : o.inStock ? "in stock" : "out of stock"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-[12px] muted">
          Checked {s.lastCheckedAt ? observed(s.lastCheckedAt) : "—"} · next {observed(s.nextCheckAt)}. A new row appears only when the price, shipping or stock changes.
        </p>
      </details>
    </li>
  );
}

export default async function TestPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  const view = m ? await labView(m) : null;
  const searching = view?.researchStatus === "researching";
  const stores = view?.stores ?? [];
  const cheapest = stores.filter((s) => s.role !== "original" && s.observations.length).sort((a, b) => a.observations.at(-1)!.price - b.observations.at(-1)!.price)[0];

  return (
    <main className="mx-auto max-w-[760px] space-y-8">
      <AutoRefresh active={searching} ms={2000} />
      <h1 className="text-[28px] font-bold tracking-[-0.02em]">Find it cheaper</h1>
      <FindForm />

      {m && !view && <p className="text-[var(--red)]">Not found.</p>}

      {view && (
        <section className="space-y-5">
          <div>
            <h2 className="text-[20px] font-bold leading-snug">{view.title}</h2>
            <p className="num text-[14px] secondary">
              {view.savedPrice != null ? <>You saw it for {ft(view.savedPrice)}</> : "Price on your link: unknown"}
              {cheapest && (
                <>
                  {" "}
                  · cheapest found: <b>{ft(cheapest.observations.at(-1)!.price)}</b> at {cheapest.store}
                </>
              )}
            </p>
          </div>

          {searching ? (
            <Status tone="cobalt" live>
              Searching {SUPPORTED_STORES.length} stores… (~30 s)
            </Status>
          ) : (
            <>
              <ul className="rows border-y border-[var(--line)]">
                {stores.map((s) => (
                  <StoreRow key={s.offerId} s={s} tracking={view.tracking} />
                ))}
                {!stores.length && <li className="py-3 muted">Not found at the supported stores.</li>}
              </ul>
              {view.unverified.length > 0 && (
                <details className="text-[13px]">
                  <summary className="act cursor-pointer list-none">{view.unverified.length} more stores (price from Google Shopping, not confirmed)</summary>
                  <ul className="mt-2 space-y-1">
                    {view.unverified.map((u) => (
                      <li key={u.url} className="flex justify-between gap-4">
                        <a href={u.url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:underline">
                          {u.store}
                        </a>
                        <span className="num shrink-0">{ft(u.serpPrice)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {view.tracking ? (
                <div className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
                  <span className="secondary">
                    <Status tone="moss">Tracking</Status> {stores.length} {stores.length === 1 ? "store" : "stores"} · alert at {view.trackConfig?.alertDropPercent ?? 10}% drop
                    {view.trackConfig?.alternatives === false ? " · no alternatives" : ""} · checked daily
                  </span>
                  <RecheckButton id={view.missionId} />
                </div>
              ) : (
                <StartTracking missionId={view.missionId} stores={SUPPORTED_STORES.map(({ host, name }) => ({ host, name }))} />
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}
