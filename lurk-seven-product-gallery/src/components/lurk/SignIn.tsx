import { Download, Puzzle, Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { EXTENSION, finishSignIn, redeemHandoff, startSignIn, useStore } from "@/lib/store";

import { Logo } from "./Logo";

/**
 * No registration: the extension is the account. When this page has no session it asks the extension (its
 * content script runs on this site) for a one-time code and signs in by itself. People who connected Telegram
 * can also sign in with a code from the bot.
 */
export function SignIn() {
  const { onAuthChange } = useStore();
  const [step, setStep] = useState<"username" | "code">("username");
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");
  const [withTelegram, setWithTelegram] = useState(false);
  /** checking → the extension answers; "none" = not installed (or no answer), "empty" = installed, nothing saved yet. */
  const [extension, setExtension] = useState<"checking" | "none" | "empty">("checking");
  const redeeming = useRef(false);

  useEffect(() => {
    const ask = () => window.postMessage({ type: "lurk:request-handoff" }, window.location.origin);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      if (e.data?.type === "lurk:extension-ready") ask();
      if (e.data?.type !== "lurk:handoff") return;
      if (typeof e.data.code !== "string") return setExtension("empty");
      if (redeeming.current) return;
      redeeming.current = true;
      redeemHandoff(e.data.code)
        .then(() => onAuthChange())
        .catch(() => {
          redeeming.current = false;
          setExtension("none");
        });
    };
    window.addEventListener("message", onMessage);
    ask();
    // No answer: the extension isn't installed (or is an old version without this).
    const t = window.setTimeout(() => setExtension((x) => (x === "checking" ? "none" : x)), 1500);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(t);
    };
  }, [onAuthChange]);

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
            {extension === "checking"
              ? "Looking for your Lurk extension…"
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
