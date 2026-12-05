import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { catalogHasPlaceholders } from "@/server/catalog-status";
import { NotificationBell } from "@/components/notification-bell";
import { chooseProvider } from "@/server/llm";
import { UserSwitcher } from "@/components/user-switcher";
import { currentUserId, listUsers } from "@/server/user";

export const metadata: Metadata = {
  title: "Lurk",
  description: "Browse anywhere. Tell us why. Let your agent do the rest.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3efe6" },
    { media: "(prefers-color-scheme: dark)", color: "#161511" },
  ],
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const placeholder = await catalogHasPlaceholders();
  const llm = chooseProvider();
  const [users, me] = await Promise.all([listUsers(), currentUserId()]);
  return (
    <html lang="en">
      <body className="min-h-screen">
        {(placeholder || llm.provider === "fake") && (
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-0.5 bg-[var(--red-solid)] px-4 py-1.5 text-center text-[13px] font-semibold text-white">
            {placeholder && <span>Placeholder data: offers, shops and prices are generated stand-ins, not real.</span>}
            {llm.provider === "fake" && <span className="opacity-90">AI steps are simulated ({llm.reason}).</span>}
          </div>
        )}
        <header className="bar sticky top-0 z-30">
          <nav className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5">
            <Link href="/" className="text-[19px] font-bold tracking-[-0.02em]">
              lurk<span className="text-[var(--saffron)]">.</span>
            </Link>
            <div className="flex items-center gap-3">
              <Link href="/priorities" className="text-[14px] font-semibold secondary hover:text-[var(--ink)]">
                Priorities
              </Link>
              <Link href="/agent" className="text-[14px] font-semibold secondary hover:text-[var(--ink)]">
                Agent
              </Link>
              <UserSwitcher users={users.map((u) => ({ id: u.id, name: u.name, persona: u.persona }))} current={me} />
              <NotificationBell />
            </div>
          </nav>
        </header>
        <div className="mx-auto max-w-5xl px-5 pb-20 pt-8">{children}</div>
      </body>
    </html>
  );
}
