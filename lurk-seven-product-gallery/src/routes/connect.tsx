import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { Logo } from "@/components/lurk/Logo";
import { Button } from "@/components/ui/button";
import { redeemHandoff, useStore } from "@/lib/store";

export const Route = createFileRoute("/connect")({
  head: () => ({
    meta: [{ title: "Opening your wishlist — Lurk" }, { name: "robots", content: "noindex" }],
  }),
  component: Connect,
});

/**
 * The extension's "Open my wishlist" lands here with a one-time code: this browser gets its own session on the
 * extension's account (no registration), the code leaves the address bar, and the wishlist opens.
 */
function Connect() {
  const navigate = useNavigate();
  const { onAuthChange } = useStore();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.search).get("code") ?? "";
    window.history.replaceState(null, "", "/connect");
    redeemHandoff(code)
      .then(() => {
        onAuthChange();
        void navigate({ to: "/wishlist", replace: true });
      })
      .catch((e: Error) => setError(e.message));
  }, [navigate, onAuthChange]);

  return (
    <main className="mx-auto max-w-md px-4 pt-16 text-center">
      <Logo wordmark={false} className="justify-center [&_svg]:size-12" />
      {error ? (
        <>
          <h1 className="mt-6 text-2xl font-extrabold tracking-[-0.03em]">
            This link didn't work.
          </h1>
          <p className="mt-3 text-[15px] text-muted-foreground">{error}</p>
          <Button asChild variant="brand" size="lg" className="mt-6 w-full">
            <Link to="/wishlist">Go to Lurk</Link>
          </Button>
        </>
      ) : (
        <>
          <h1 className="mt-6 text-2xl font-extrabold tracking-[-0.03em]">
            Opening your wishlist…
          </h1>
          <p className="mt-3 text-[15px] text-muted-foreground">One moment.</p>
        </>
      )}
    </main>
  );
}
