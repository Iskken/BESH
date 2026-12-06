import { Download, Puzzle, Send } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { EXTENSION, finishSignIn, startSignIn, useStore } from "@/lib/store";

import { Logo } from "./Logo";

/**
 * No registration: the extension is the account, and the store signs this site in to it by itself. This screen
 * shows while that happens, or why it can't (no extension, nothing saved yet). People who connected Telegram
 * can also sign in with a code from the bot.
 */
export function SignIn() {
  // The store signs this site in to the extension's account by itself (see store.tsx); this shows where that stands.
  const { onAuthChange, extension } = useStore();
  const [step, setStep] = useState<"username" | "code">("username");
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");
  const [withTelegram, setWithTelegram] = useState(false);
  async function onUsername(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await startSignIn(username);
      setSentTo(r.sentTo);
      setStep("code");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await finishSignIn(username, code);
      onAuthChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field =
    "h-12 w-full rounded-2xl bg-secondary/70 px-4 text-base placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-brand";
  return (
    <div className="mx-auto max-w-md pt-6 text-center sm:pt-12">
      <Logo wordmark={false} className="justify-center [&_svg]:size-12" />
      <h1 className="mt-6 text-3xl font-extrabold tracking-[-0.03em] sm:text-4xl">
        Open your wishlist
      </h1>
      <p className="mt-3 text-[15px] text-muted-foreground">
        No account to create: your wishlist lives in the Lurk extension.
      </p>

      <div className="mt-8 rounded-[1.5rem] bg-secondary/60 p-5 text-left">
        <p className="flex items-start gap-3 text-[15px]">
          <Puzzle className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
          <span>
            {extension === "checking" || extension === "ready"
              ? "Opening your wishlist from the Lurk extension…"
              : extension === "empty"
                ? "Your extension is ready. Save your first product with the Save to Lurk button on any shop page, then come back: this page opens your wishlist by itself."
                : "Install the Lurk extension and press Save to Lurk on any product page. This page then opens your wishlist by itself."}
          </span>
        </p>
        {extension === "none" ? (
          <Button asChild variant="brand" size="lg" className="mt-4 w-full">
            <a href={`/${EXTENSION.file}`} download={EXTENSION.file}>
              <Download />
              Get the extension
            </a>
          </Button>
        ) : null}
      </div>

      {!withTelegram ? (
        <button
          type="button"
          onClick={() => setWithTelegram(true)}
          className="mt-6 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Connected Telegram already? Sign in with Telegram
        </button>
      ) : step === "username" ? (
        <form onSubmit={onUsername} className="mt-8 space-y-3 text-left">
          <label htmlFor="tg-username" className="text-sm font-semibold">
            Your Telegram @username
          </label>
          <input
            id="tg-username"
            autoFocus
            autoComplete="username"
            placeholder="@yourname"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={field}
          />
          <Button
            type="submit"
            variant="brand"
            size="lg"
            className="w-full"
            disabled={busy || username.trim().length < 2}
          >
            <Send />
            {busy ? "Sending…" : "Send me a code"}
          </Button>
        </form>
      ) : (
        <form onSubmit={onCode} className="mt-8 space-y-3 text-left">
          <label htmlFor="tg-code" className="text-sm font-semibold">
            Code from @lurkagentbot (sent to {sentTo})
          </label>
          <input
            id="tg-code"
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className={`${field} tracking-[0.3em] tabular-nums`}
          />
          <Button
            type="submit"
            variant="brand"
            size="lg"
            className="w-full"
            disabled={busy || code.length !== 6}
          >
            {busy ? "Checking…" : "Sign in"}
          </Button>
          <button
            type="button"
            onClick={() => setStep("username")}
            className="w-full text-sm text-muted-foreground hover:text-foreground"
          >
            Use a different username
          </button>
        </form>
      )}
      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl bg-destructive/10 px-4 py-3 text-left text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
