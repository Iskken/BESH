import Link from "next/link";
import { loadOffers } from "@/server/providers/fixture";
import { telegramConfigured, telegramEnabled } from "@/server/notify";
import { SourceBadges } from "@/components/badges";
import { observed, total } from "@/components/format";
import { ResetButton, SimulatePrice, TelegramToggle } from "@/components/admin-controls";

export const dynamic = "force-dynamic";

/** Hidden admin page (architecture §10): simulate price changes, reset the demo, toggle Telegram. */
export default async function AdminPage() {
  const offers = (await loadOffers()).sort((a, b) => a.id.localeCompare(b.id));
  return (
    <main className="space-y-8">
      <div>
        <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em]">Admin</h1>
        <p className="mt-1 secondary">Demo controls. Nothing here runs on a schedule.</p>
        <p className="mt-2 flex gap-4 text-[14px]">
          <Link href="/admin/users" className="link">
            Users and what the agent learned →
          </Link>
          <Link href="/admin/data" className="link">
            All data
          </Link>
        </p>
      </div>
      <section className="flex flex-wrap items-center gap-6 border-y border-[var(--line)] py-4">
        <ResetButton />
        <TelegramToggle configured={telegramConfigured()} enabled={await telegramEnabled()} />
      </section>
      <section>
        <h2 className="text-[17px] font-semibold">Simulate a price change</h2>
        <p className="mb-4 mt-1 max-w-[70ch] text-[14px] secondary">
          Writes a <b>simulated</b> price observation (labelled in the UI) and re-runs every active mission that references the offer.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead className="border-b border-[var(--line)]">
              <tr className="label text-left">
                <th className="py-2 font-semibold">Offer</th>
                <th className="py-2 font-semibold">Current total</th>
                <th className="py-2 font-semibold">Observed</th>
                <th className="py-2 font-semibold">New price (Ft)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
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
