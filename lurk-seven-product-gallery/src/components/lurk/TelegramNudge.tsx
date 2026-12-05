import { Send, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { connectTelegram, useStore } from "@/lib/store";

const DISMISSED = "lurk_tg_nudge_dismissed";

/**
 * After a few saved items, suggest connecting Telegram: without it, the wishlist lives only in this extension's
 * account and is lost on reinstall. Hidden once connected, or after "Not now" (remembered in this browser).
 */
export function TelegramNudge() {
  const { items, profile } = useStore();
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(DISMISSED) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);
  if (dismissed || profile.telegramConnected || items.length < 3) return null;

  return (
    <aside className="animate-rise mt-6 flex flex-col gap-4 rounded-[1.75rem] bg-brand-soft p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Keep your wishlist safe</p>
        <p className="mt-0.5 text-sm text-foreground/75">
          Connect Telegram to get price alerts and keep your {items.length} items if you reinstall
          the extension or switch computers.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="brand"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const { url } = await connectTelegram();
              window.open(url, "_blank", "noopener,noreferrer");
              toast("Press Start in Telegram to finish connecting.");
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Send />
          {busy ? "Opening…" : "Connect Telegram"}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Not now"
          onClick={() => {
            setDismissed(true);
            try {
              window.localStorage.setItem(DISMISSED, "1");
            } catch {
              // private mode: hidden for this visit only
            }
          }}
        >
          <X />
        </Button>
      </div>
    </aside>
  );
}
