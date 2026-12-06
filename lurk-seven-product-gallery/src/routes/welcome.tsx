import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Logo } from "@/components/lurk/Logo";
import { Onboarding, type OnboardingStage } from "@/components/lurk/Onboarding";
import type { WishlistItem } from "@/lib/demo-data";
import { finishOnboarding, startOnboarding, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/welcome")({
  validateSearch: (search: Record<string, unknown>): { preview?: boolean } =>
    search["preview"] === 1 || search["preview"] === "1" || search["preview"] === true
      ? { preview: true }
      : {},
  head: () => ({
    meta: [
      { title: "Get started — Lurk" },
      { name: "description", content: "Add Lurk to Chrome and save your first item." },
    ],
  }),
  component: Welcome,
});

/** Shown in the preview's last step (a made-up item; the preview never touches the account). */
const SAMPLE: WishlistItem = {
  id: "preview",
  name: "Sony WH-1000XM5 headphones",
  brand: "Sony",
  image: null,
  price: 119990,
  savedPrice: 119990,
  note: "",
  status: "saved",
  priority: false,
  timing: "",
  recommendation: { title: "", reasoning: "" },
  offers: [],
  alternatives: [],
  history: [],
};

function Welcome() {
  const { preview } = Route.useSearch();
  return (
    <div className="min-h-dvh bg-background">
      <header className="flex items-center justify-between px-5 pt-5 sm:px-8">
        <Link to="/" aria-label="Lurk, home">
          <Logo />
        </Link>
      </header>
      <main className="px-5 pb-24 pt-6 sm:pt-10">{preview ? <Preview /> : <Live />}</main>
    </div>
  );
}

/** The real first run: where this browser is, from the extension and the account. */
function Live() {
  const { needsSignIn, extension, items, loaded } = useStore();
  const signedInWithItems = !needsSignIn && items.length > 0;
  const stage: OnboardingStage | "checking" = signedInWithItems
    ? "done"
    : extension === "none"
      ? "install"
      : extension === "empty" || (!needsSignIn && loaded)
        ? "save"
        : "checking";
  useEffect(() => {
    if (stage === "install" || stage === "save") startOnboarding();
    if (stage === "done") finishOnboarding();
  }, [stage]);

  if (stage === "checking")
    return (
      <div className="pt-16 text-center" role="status">
        <Loader2 className="mx-auto size-5 animate-spin text-brand" aria-hidden="true" />
        <p className="mt-3 text-[15px] text-muted-foreground">Looking for Lurk in this browser…</p>
      </div>
    );
  return <Onboarding stage={stage} item={items[0] ?? null} />;
}

const PREVIEW_STAGES: { id: OnboardingStage; label: string }[] = [
  { id: "install", label: "1 · No extension" },
  { id: "save", label: "2 · Added, nothing saved" },
  { id: "done", label: "3 · First item saved" },
];

/** /welcome?preview=1: every screen of the guide, switchable, without touching this browser's account. */
function Preview() {
  const [stage, setStage] = useState<OnboardingStage>("install");
  return (
    <>
      <div
        role="region"
        aria-label="Preview controls"
        className="mx-auto mb-8 flex max-w-2xl flex-wrap items-center gap-2 rounded-2xl border border-dashed border-brand/40 px-3 py-2 text-sm"
      >
        <span className="rounded-full bg-brand px-2 py-0.5 text-[12px] font-semibold text-brand-foreground">
          Preview
        </span>
        {PREVIEW_STAGES.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={stage === s.id}
            onClick={() => setStage(s.id)}
            className={cn(
              "rounded-full px-3 py-1 font-medium transition-colors",
              stage === s.id
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {s.label}
          </button>
        ))}
        <Link to="/wishlist" className="ml-auto font-medium text-brand hover:underline">
          Exit preview
        </Link>
      </div>
      <Onboarding stage={stage} item={SAMPLE} />
    </>
  );
}
