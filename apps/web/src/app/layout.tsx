import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { catalogHasPlaceholders } from "@/server/catalog-status";
import { NotificationBell } from "@/components/notification-bell";
import { chooseProvider } from "@/server/llm";

export const metadata: Metadata = {
  title: "lurk.",
  description: "Browse anywhere. Tell us why. Let your agent do the rest.",
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const placeholder = catalogHasPlaceholders();
  const llm = chooseProvider();
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {placeholder && (
          <div className="bg-red-600 px-4 py-1.5 text-center text-xs font-semibold text-white">
            PLACEHOLDER DATA — offers, retailers and prices below are generated stand-ins, not real. Load data/fixtures/offers.json and run `pnpm reset`.
          </div>
        )}
        {llm.provider === "fake" && (
          <div className="bg-amber-400 px-4 py-1 text-center text-xs font-semibold text-amber-950">
            AI STEPS ARE SIMULATED — {llm.reason}; a deterministic rule-based stand-in is interpreting, ranking and explaining.
          </div>
        )}
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
            <Link href="/" className="text-xl font-extrabold tracking-tight">
              lurk.
            </Link>
            <nav id="header-slot" className="flex items-center gap-4 text-sm text-stone-600">
              <Link href="/">Wishlist</Link>
              <NotificationBell />
            </nav>
          </div>
        </header>
        <div className="mx-auto max-w-6xl px-6 py-6">{children}</div>
      </body>
    </html>
  );
}
