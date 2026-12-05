import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { catalogHasPlaceholders } from "@/server/catalog-status";
import { NotificationBell } from "@/components/notification-bell";
import { chooseProvider } from "@/server/llm";

export const metadata: Metadata = {
  title: "Lurk",
  description: "Browse anywhere. Tell us why. Let your agent do the rest.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9f0f7" },
    { media: "(prefers-color-scheme: dark)", color: "#070d18" },
  ],
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const placeholder = catalogHasPlaceholders();
  const llm = chooseProvider();
  return (
    <html lang="en">
      <body className="min-h-screen">
        <div className="field" />
        {(placeholder || llm.provider === "fake") && (
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 bg-[var(--red-solid)] px-4 py-1.5 text-center text-[13px] font-semibold text-white">
            {placeholder && <span>Placeholder data: offers, shops and prices are generated stand-ins, not real.</span>}
            {llm.provider === "fake" && <span className="opacity-90">AI steps are simulated ({llm.reason}).</span>}
          </div>
        )}
        <header className="sticky top-3 z-30 mx-auto mt-3 max-w-6xl px-4 sm:px-6">
          <nav className="glass glass-pill flex h-14 items-center justify-between pl-5 pr-2">
            <Link href="/" className="flex items-center gap-2 text-[19px] font-bold tracking-tight">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-blue-600 text-[13px] font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.5)]">
                L
              </span>
              lurk
            </Link>
            <div className="flex items-center gap-1">
              <Link href="/" className="btn btn-plain btn-sm text-[var(--ink-2)]">
                Wishlist
              </Link>
              <NotificationBell />
            </div>
          </nav>
        </header>
        <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">{children}</div>
      </body>
    </html>
  );
}
