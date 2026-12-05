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
      <h1 className="text-2xl font-bold">Admin</h1>
      <section className="flex flex-wrap items-center gap-4 rounded-xl border border-stone-200 bg-white p-4">
        <ResetButton />
        <TelegramToggle configured={telegramConfigured()} enabled={telegramEnabled()} />
      </section>
      <section className="rounded-xl border border-stone-200 bg-white p-4">
        <h2 className="font-semibold">Simulate price change</h2>
        <p className="mb-3 text-sm text-stone-500">Writes a <b>simulated</b> price observation (labelled in the UI) and re-runs every active mission that references the offer. There is no scheduler.</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-stone-500">
              <th className="py-1">Offer</th>
              <th>Current total</th>
              <th>Observed</th>
              <th>New price (Ft)</th>
            </tr>
          </thead>
          <tbody>
            {offers.map((o) => (
              <tr key={o.id} className="border-t border-stone-100 align-top">
                <td className="py-2 pr-2">
                  <div className="text-xs text-stone-400">{o.id} · {o.retailer}</div>
                  <div>{o.title}</div>
                  <div className="flex gap-1"><SourceBadges source={o.source} observationSource={o.observationSource} /></div>
                </td>
                <td className="py-2 pr-2 whitespace-nowrap">{total(o.total)}</td>
                <td className="py-2 pr-2 whitespace-nowrap text-xs text-stone-500">{observed(o.observedAt)}</td>
                <td className="py-2">
                  <SimulatePrice offerId={o.id} current={o.price.amount} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
