import { Download, Heart, Loader2, Send } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  EXTENSION,
  continueWithExtension,
  finishSignIn,
  isSignedOut,
  startOnboarding,
  startSignIn,
  useStore,
} from "@/lib/store";

import { Logo } from "./Logo";
import { Onboarding } from "./Onboarding";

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
  const [continuing, setContinuing] = useState(false);
  const state =
    extension === "none"
      ? "install"
      : extension === "empty"
        ? "ready"
        : extension === "ready" && isSignedOut() && !continuing
          ? "signedOut"
          : "connecting";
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
  // New here (no extension, or nothing saved yet): the step-by-step guide.
  const guide = state === "install" ? "install" : state === "ready" ? "save" : null;
  useEffect(() => {
    if (guide) startOnboarding();
  }, [guide]);
  if (guide && !withTelegram)
    return (
      <div className="pt-2 sm:pt-4">
        <Onboarding stage={guide} />
        <p className="mt-10 text-center">
          <button
            type="button"
            onClick={() => setWithTelegram(true)}
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Connected Telegram before? Sign in with Telegram
          </button>
        </p>
      </div>
    );

  return (
    <div className="mx-auto max-w-sm pt-10 text-center sm:pt-20">
      <Logo wordmark={false} className="justify-center [&_svg]:size-10" />

      {state === "connecting" ? (
        <div className="mt-8" role="status">
          <Loader2 className="mx-auto size-5 animate-spin text-brand" aria-hidden="true" />
          <p className="mt-3 text-[15px] text-muted-foreground">Opening your wishlist…</p>
        </div>
      ) : state === "signedOut" ? (
        <div className="mt-6">
          <h1 className="text-2xl font-bold tracking-tight">You're signed out</h1>
          <p className="mt-2 text-[15px] text-muted-foreground">
            Your wishlist is safe in the Lurk extension.
          </p>
          <Button
            variant="brand"
            className="mt-6 rounded-full px-6"
            onClick={() => {
              setContinuing(true);
              continueWithExtension();
            }}
          >
            Open my wishlist
          </Button>
        </div>
      ) : state === "ready" ? (
        <div className="mt-6">
          <h1 className="text-2xl font-bold tracking-tight">You're all set</h1>
          <p className="mt-2 text-[15px] text-muted-foreground">
            Find something you like in any shop and tap
          </p>
          {/* What the button looks like on shop pages, so it's easy to spot. */}
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-sm font-semibold shadow-soft">
            <Heart className="size-3.5 text-brand" aria-hidden="true" />
            Save to Lurk
          </span>
          <p className="mt-3 text-sm text-muted-foreground">
            It shows up here right away. No account needed.
          </p>
        </div>
      ) : (
        <div className="mt-6">
          <h1 className="text-2xl font-bold tracking-tight">Your wishlist, wherever you shop</h1>
          <p className="mt-2 text-[15px] text-muted-foreground">
            Add the Lurk extension and save anything with one tap. No account needed.
          </p>
          <Button asChild variant="brand" className="mt-6 rounded-full px-6">
            <a href={`/${EXTENSION.file}`} download={EXTENSION.file}>
              <Download />
              Get the extension
            </a>
          </Button>
        </div>
      )}

      {!withTelegram ? (
        <button
          type="button"
          onClick={() => setWithTelegram(true)}
          className="mt-10 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Connected Telegram before? Sign in with Telegram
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
