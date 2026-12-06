import { Link } from "@tanstack/react-router";
import { Check, Copy, Download } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { EXTENSION } from "@/lib/store";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/lib/wishlist";

import { ProductImage } from "./ProductImage";

/** Where a new user is: installing the extension, saving a first item, or done. */
export type OnboardingStage = "install" | "save" | "done";

const STEPS: { id: OnboardingStage; label: string }[] = [
  { id: "install", label: "Add Lurk to Chrome" },
  { id: "save", label: "Save something" },
  { id: "done", label: "Done" },
];

/** Shops with product pages Lurk reads well (any shop works for saving). */
const SHOPS = [
  { name: "eMAG", url: "https://www.emag.hu" },
  { name: "PCX", url: "https://www.pcx.hu" },
  { name: "iPon", url: "https://ipon.hu" },
];

/**
 * The first-run guide, spelled out step by step: the extension is installed from a zip (no store listing yet),
 * so every click is named and drawn. The page moves on by itself: the extension opens it after installing, and
 * the first Save signs this site in (see store.tsx).
 */
export function Onboarding({
  stage,
  item,
}: {
  stage: OnboardingStage;
  item?: WishlistItem | null;
}) {
  return (
    <div className="mx-auto max-w-2xl">
      <Stepper stage={stage} />
      {stage === "install" ? (
        <InstallStep />
      ) : stage === "save" ? (
        <SaveStep />
      ) : (
        <DoneStep item={item ?? null} />
      )}
    </div>
  );
}

function Stepper({ stage }: { stage: OnboardingStage }) {
  const at = STEPS.findIndex((s) => s.id === stage);
  return (
    <ol aria-label="Getting started" className="flex items-center justify-center gap-2 text-[13px]">
      {STEPS.map((s, i) => (
        <li key={s.id} className="flex items-center gap-2">
          <span
            aria-current={i === at ? "step" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold",
              i === at
                ? "bg-brand text-brand-foreground"
                : i < at
                  ? "bg-brand-soft text-brand"
                  : "bg-secondary text-muted-foreground",
            )}
          >
            {i < at ? <Check className="size-3.5" aria-hidden="true" /> : <span>{i + 1}</span>}
            <span className={cn(i !== at && "hidden sm:inline")}>{s.label}</span>
            {i < at ? <span className="sr-only">(done)</span> : null}
          </span>
          {i < STEPS.length - 1 ? (
            <span className="h-px w-4 bg-border sm:w-6" aria-hidden="true" />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function Heading({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="mt-6 text-center">
      <h1 className="text-3xl font-extrabold tracking-[-0.03em]">{title}</h1>
      {lead ? <p className="mt-1.5 text-[15px] text-muted-foreground">{lead}</p> : null}
    </div>
  );
}

/** Short numbered steps in one card. */
function Steps({ children }: { children: ReactNode }) {
  return (
    <ol className="mt-6 space-y-4 rounded-[1.75rem] bg-surface p-5 text-[15px] shadow-soft [counter-reset:step] sm:p-6">
      {children}
    </ol>
  );
}
function Step({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 [counter-increment:step] before:flex before:size-7 before:shrink-0 before:items-center before:justify-center before:rounded-full before:bg-brand-soft before:text-[13px] before:font-bold before:text-brand before:content-[counter(step)]">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">{children}</div>
    </li>
  );
}

function isDesktopChrome(): boolean {
  if (typeof navigator === "undefined") return true;
  const ua = navigator.userAgent;
  return /Chrome\//.test(ua) && !/Mobile|Android|iPhone|iPad/.test(ua);
}

function InstallStep() {
  const [copied, setCopied] = useState(false);
  const [chrome, setChrome] = useState(true);
  useEffect(() => setChrome(isDesktopChrome()), []);

  return (
    <>
      <Heading title="Add Lurk to Chrome" lead="Takes about a minute." />
      {!chrome ? (
        <p role="note" className="mt-4 rounded-2xl bg-brand-soft px-4 py-2.5 text-center text-sm">
          Open this page in Chrome on a computer (Edge, Brave and Arc work too).
        </p>
      ) : null}
      <Steps>
        <Step>
          <Button asChild variant="brand" size="sm" className="rounded-full">
            <a href={`/${EXTENSION.file}`} download={EXTENSION.file}>
              <Download />
              Download Lurk
            </a>
          </Button>
          <span>and unzip it</span>
        </Step>
        <Step>
          <span>Open</span>
          <code className="rounded-lg bg-secondary px-2 py-0.5 font-mono text-[14px]">
            chrome://extensions
          </code>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText("chrome://extensions").then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              });
            }}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </Step>
        <Step>
          <span>
            Turn on <strong>Developer mode</strong> (top right)
          </span>
        </Step>
        <Step>
          <span>
            Click <strong>Load unpacked</strong> and pick the <strong>Lurk-Extension</strong> folder
          </span>
        </Step>
      </Steps>
      <p className="mt-4 text-center text-[13px] text-muted-foreground">
        Lurk opens the next step by itself.{" "}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="font-medium text-brand hover:underline"
        >
          Already added? Refresh
        </button>
      </p>
    </>
  );
}

export function SaveButtonPicture({
  pulse = false,
  className,
}: {
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex", className)} aria-hidden="true">
      {pulse ? (
        <span className="absolute -inset-1.5 animate-ping rounded-[14px] bg-brand/30 motion-reduce:animate-none" />
      ) : null}
      <span className="relative inline-flex h-[38px] w-[66px] items-center justify-center gap-2 rounded-[10px] border border-[#e8e4ee] bg-white shadow-[0_2px_6px_#19142524]">
        <img src="/lurk-button-logo.webp" alt="" className="size-[23px]" draggable={false} />
        <svg viewBox="0 0 24 24" className="size-[18px] fill-none stroke-[#141414] stroke-[1.75]">
          <path
            strokeLinejoin="round"
            d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"
          />
        </svg>
      </span>
    </span>
  );
}

/** A shop's product page in miniature, with the Save button where it really shows up: bottom-right. */
function SaveStep() {
  return (
    <>
      <Heading title="Save your first item" />
      <Steps>
        <Step>
          <span>Open any product page in an online shop, e.g.</span>
          {SHOPS.map((s) => (
            <a
              key={s.name}
              href={s.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-brand hover:underline"
            >
              {s.name}
            </a>
          ))}
        </Step>
        <Step>
          <span>Click</span>
          <SaveButtonPicture pulse />
          <span>
            in the <strong>bottom-right corner</strong>
          </span>
        </Step>
      </Steps>
      <p
        role="status"
        className="mt-4 flex items-center justify-center gap-2 text-[13px] font-medium text-brand"
      >
        <span className="relative flex size-2" aria-hidden="true">
          <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:animate-none" />
          <span className="relative size-2 rounded-full bg-current" />
        </span>
        Waiting for your first item. This page moves on by itself.
      </p>
    </>
  );
}

export function DoneStep({
  item,
  onContinue,
}: {
  item: WishlistItem | null;
  onContinue?: () => void;
}) {
  return (
    <>
      <Heading title="Saved! 🎉" lead="Your first item is on your wishlist." />
      {item ? (
        <div className="mx-auto mt-6 flex max-w-sm items-center gap-3 rounded-[1.5rem] bg-surface p-3 shadow-soft">
          <ProductImage src={item.image} alt={item.name} className="size-16 shrink-0 rounded-xl" />
          <div className="min-w-0 text-left">
            <p className="truncate font-semibold">{item.name}</p>
            <p className="text-sm tabular-nums text-muted-foreground">
              {item.price > 0 ? formatPrice(item.price, item.currency) : "No price yet"}
            </p>
          </div>
        </div>
      ) : null}
      <ul className="mx-auto mt-6 max-w-md space-y-2.5 text-[14px]">
        {[
          "Lurk is checking other shops for a better price. Takes a few minutes.",
          "Save more with the same button on any product page.",
        ].map((t) => (
          <li key={t} className="flex gap-2.5">
            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            <span className="text-muted-foreground">{t}</span>
          </li>
        ))}
      </ul>
      <div className="mt-8 text-center">
        {onContinue ? (
          <Button variant="brand" size="lg" className="rounded-full px-7" onClick={onContinue}>
            Open my wishlist
          </Button>
        ) : (
          <Button asChild variant="brand" size="lg" className="rounded-full px-7">
            <Link to="/wishlist">Open my wishlist</Link>
          </Button>
        )}
      </div>
    </>
  );
}
