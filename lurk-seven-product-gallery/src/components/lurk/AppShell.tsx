import { Link } from "@tanstack/react-router";
import { Heart, Plus, Sparkles, User } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

import { DemoBadge } from "./DemoBadge";
import { SignIn } from "./SignIn";
import { Logo } from "./Logo";

const NAV = [
  { to: "/wishlist", label: "Wishlist", icon: Heart },
  { to: "/assistant", label: "Assistant", icon: Sparkles },
  { to: "/profile", label: "Profile", icon: User },
] as const;

interface Props {
  children: ReactNode;
  /** "white" gives the Assistant its clean white page. */
  tone?: "default" | "white";
  width?: "narrow" | "wide" | "full";
  mainClassName?: string;
}

export function AppShell({ children, tone = "default", width = "wide", mainClassName }: Props) {
  const { openAdd, items, error, needsSignIn } = useStore();
  const simulated = items.some((i) => i.simulated);
  const badge = simulated ? (
    <DemoBadge label="Live data · some prices simulated" />
  ) : (
    <DemoBadge label="Live data" />
  );

  return (
    <div className={cn("min-h-dvh", tone === "white" ? "bg-surface" : "bg-background")}>
      {/* Desktop: centered floating glass bar */}
      <header className="fixed inset-x-0 top-4 z-40 hidden justify-center px-4 md:flex">
        <nav aria-label="Main" className="glass flex items-center gap-1 rounded-full p-1.5">
          <Link to="/" className="flex h-9 items-center rounded-full px-3" aria-label="Lurk, home">
            <Logo className="align-middle" />
          </Link>
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              activeProps={{ className: "bg-foreground/[0.07] !text-foreground" }}
            >
              {item.label}
            </Link>
          ))}
          <Button
            variant="brand"
            size="icon"
            className="ml-1 size-9"
            aria-label="Add item"
            onClick={() => openAdd()}
          >
            <Plus />
          </Button>
        </nav>
      </header>
      <div className="fixed right-5 top-7 z-40 hidden lg:block">{badge}</div>

      {/* Phone: logo row on top, floating glass bar at the bottom */}
      <div className="flex items-center justify-between px-5 pt-5 md:hidden">
        <Link to="/" aria-label="Lurk, home">
          <Logo />
        </Link>
        {badge}
      </div>

      <main
        className={cn(
          "mx-auto px-5 pb-40 pt-8 md:pb-24 md:pt-32",
          width === "narrow" ? "max-w-2xl" : width === "full" ? "max-w-6xl" : "max-w-5xl",
          mainClassName,
        )}
      >
        {error ? (
          <p
            role="alert"
            className="mb-6 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        {needsSignIn ? <SignIn /> : children}
      </main>

      <nav
        aria-label="Main"
        className="glass fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-md items-center justify-between rounded-full p-1.5 md:hidden"
      >
        {NAV.map((item) => (
          <MobileLink key={item.to} {...item} />
        ))}
        <button
          type="button"
          onClick={() => openAdd()}
          aria-label="Add item"
          className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-brand text-brand-foreground shadow-soft transition-transform duration-200 ease-fluid active:scale-95"
        >
          <Plus className="size-5" />
        </button>
      </nav>
    </div>
  );
}

function MobileLink({ to, label, icon: Icon }: (typeof NAV)[number]) {
  return (
    <Link
      to={to}
      className="flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-medium text-muted-foreground transition-colors"
      activeProps={{ className: "!text-foreground" }}
    >
      <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
      {label}
    </Link>
  );
}
