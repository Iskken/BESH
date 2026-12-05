import { Send } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { finishSignIn, startSignIn, useStore } from "@/lib/store";

import { Logo } from "./Logo";

/**
 * "Sign in with Telegram": type your Telegram @username, get a 6-digit code from @lurkagentbot, type it here.
 * Nobody can open your wishlist without access to your Telegram.
 */
export function SignIn() {
  const { onAuthChange } = useStore();
  const [step, setStep] = useState<"username" | "code">("username");
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");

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

  const field = "h-12 w-full rounded-2xl bg-secondary/70 px-4 text-base placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-brand";
  return (
    <div className="mx-auto max-w-md pt-6 text-center sm:pt-12">
      <Logo wordmark={false} className="justify-center [&_svg]:size-12" />
      <h1 className="mt-6 text-3xl font-extrabold tracking-[-0.03em] sm:text-4xl">Sign in with Telegram</h1>
      <p className="mt-3 text-[15px] text-muted-foreground">
        Your Lurk account is your Telegram account. New here? Send any message to{" "}
        <a href="https://t.me/lurkagentbot" target="_blank" rel="noopener noreferrer" className="font-medium text-brand hover:underline">
          @lurkagentbot
        </a>{" "}
        first.
      </p>

      {step === "username" ? (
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
          <Button type="submit" variant="brand" size="lg" className="w-full" disabled={busy || username.trim().length < 2}>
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
          <Button type="submit" variant="brand" size="lg" className="w-full" disabled={busy || code.length !== 6}>
            {busy ? "Checking…" : "Sign in"}
          </Button>
          <button type="button" onClick={() => setStep("username")} className="w-full text-sm text-muted-foreground hover:text-foreground">
            Use a different username
          </button>
        </form>
      )}
      {error ? (
        <p role="alert" className="mt-4 rounded-2xl bg-destructive/10 px-4 py-3 text-left text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
