import { loadOffers } from "@/server/providers/fixture";
import { telegramConfigured, telegramEnabled } from "@/server/notify";
import { SourceBadges } from "@/components/badges";
import { observed, total } from "@/components/format";
import { ResetButton, SimulatePrice, TelegramToggle } from "@/components/admin-controls";

export const dynamic = "force-dynamic";

/** Hidden admin page (architecture §10): simulate price changes, reset the demo, toggle Telegram. */
export default function AdminPage() {
  const offers = loadOffers().sort((a, b) => a.id.localeCompare(b.id));
  return (
    <main className="space-y-6">
      <div>
        <h1 className="text-[34px] font-bold leading-tight tracking-tight">Admin</h1>
        <p className="secondary">Demo controls. Nothing here runs on a schedule.</p>
      </div>
      <section className="glass flex flex-wrap items-center gap-4 p-5">
        <ResetButton />
        <TelegramToggle configured={telegramConfigured()} enabled={telegramEnabled()} />
      </section>
      <section className="glass p-5 sm:p-6">
        <h2 className="text-[19px] font-semibold tracking-tight">Simulate a price change</h2>
        <p className="mb-4 mt-1 max-w-[70ch] text-[14px] secondary">
          Writes a <b>simulated</b> price observation (labelled in the UI) and re-runs every active mission that references the offer.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="label text-left">
                <th className="py-2 font-semibold">Offer</th>
                <th className="py-2 font-semibold">Current total</th>
                <th className="py-2 font-semibold">Observed</th>
                <th className="py-2 font-semibold">New price (Ft)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hairline)]">
              {offers.map((o) => (
                <tr key={o.id} className="align-top">
                  <td className="py-3 pr-3">
                    <div className="text-[12px] muted">
                      {o.id} · {o.retailer}
                    </div>
                    <div className="font-medium leading-snug">{o.title}</div>
                    <div className="mt-1 flex gap-1">
                      <SourceBadges source={o.source} observationSource={o.observationSource} />
                    </div>
                  </td>
                  <td className="num py-3 pr-3">{total(o.total)}</td>
                  <td className="num py-3 pr-3 text-[13px] muted">{observed(o.observedAt)}</td>
                  <td className="py-3">
                    <SimulatePrice offerId={o.id} current={o.price.amount} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
