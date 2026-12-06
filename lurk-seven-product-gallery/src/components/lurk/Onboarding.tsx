import { Link } from "@tanstack/react-router";
import { Check, Copy, Download, FileArchive, Folder, RotateCw } from "lucide-react";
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
  { name: "Notebook.hu", url: "https://www.notebook.hu" },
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

function Heading({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="mt-8 text-center">
      <h1 className="text-3xl font-extrabold tracking-[-0.03em] sm:text-4xl">{title}</h1>
      <p className="mx-auto mt-2 max-w-md text-[15px] text-muted-foreground">{lead}</p>
    </div>
  );
}

/** One numbered instruction with an optional picture of exactly what to look for. */
function Instruction({
  n,
  title,
  children,
  picture,
}: {
  n: number;
  title: string;
  children?: ReactNode;
  picture?: ReactNode;
}) {
  return (
    <li className="flex gap-4 rounded-[1.5rem] bg-surface p-4 shadow-soft sm:p-5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {children ? <div className="mt-1 text-[14px] text-muted-foreground">{children}</div> : null}
        {picture ? <div className="mt-3">{picture}</div> : null}
      </div>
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
      <Heading
        title="Add Lurk to Chrome"
        lead="Takes about a minute. Lurk isn't in the Chrome Web Store yet, so you add it by hand. Just follow these steps."
      />
      {!chrome ? (
        <p role="note" className="mt-6 rounded-2xl bg-brand-soft px-4 py-3 text-sm">
          Lurk works in <strong>Chrome on a computer</strong> (also Edge, Brave and Arc). Open this
          page there to add it.
        </p>
      ) : null}
      <ol className="mt-8 space-y-3">
        <Instruction n={1} title="Download Lurk">
          <p>The file Lurk-Extension.zip goes to your Downloads folder.</p>
          <Button asChild variant="brand" className="mt-3 rounded-full px-5">
            <a href={`/${EXTENSION.file}`} download={EXTENSION.file}>
              <Download />
              Download Lurk
            </a>
          </Button>
        </Instruction>
        <Instruction
          n={2}
          title="Unzip it"
          picture={
            <div
              className="flex items-center gap-3 text-[13px] text-muted-foreground"
              aria-hidden="true"
            >
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-secondary px-3 py-2">
                <FileArchive className="size-4" /> Lurk-Extension.zip
              </span>
              →
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-secondary px-3 py-2 text-foreground">
                <Folder className="size-4 text-brand" /> Lurk-Extension
              </span>
            </div>
          }
        >
          <p>
            Double-click the downloaded file. You get a folder called{" "}
            <strong>Lurk-Extension</strong>.
          </p>
        </Instruction>
        <Instruction n={3} title="Open Chrome's extensions page">
          <p>Copy this, paste it into Chrome's address bar and press Enter.</p>
          <div className="mt-3 flex items-center gap-2">
            <code className="rounded-xl bg-secondary px-3 py-2 font-mono text-[14px] text-foreground">
              chrome://extensions
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard?.writeText("chrome://extensions").then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                });
              }}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </Instruction>
        <Instruction
          n={4}
          title="Turn on Developer mode"
          picture={
            <ChromeBar>
              <span className="text-muted-foreground">Extensions</span>
              <span className="ml-auto inline-flex items-center gap-2 rounded-lg px-2 py-1 ring-2 ring-brand">
                Developer mode
                <span className="relative inline-flex h-4 w-7 items-center rounded-full bg-brand">
                  <span className="absolute right-0.5 size-3 rounded-full bg-white" />
                </span>
              </span>
            </ChromeBar>
          }
        >
          <p>
            It's the switch in the <strong>top-right corner</strong> of that page.
          </p>
        </Instruction>
        <Instruction
          n={5}
          title="Click “Load unpacked” and pick the Lurk-Extension folder"
          picture={
            <ChromeBar>
              <span className="rounded-lg px-2.5 py-1 font-medium text-brand ring-2 ring-brand">
                Load unpacked
              </span>
              <span className="text-muted-foreground">Pack extension</span>
              <span className="text-muted-foreground">Update</span>
            </ChromeBar>
          }
        >
          <p>
            The button appears top-left once Developer mode is on. Choose the folder from step 2.
          </p>
        </Instruction>
      </ol>
      <div className="mt-6 rounded-[1.5rem] border border-dashed border-border p-4 text-center text-[14px] text-muted-foreground">
        <p>
          <strong className="text-foreground">That's it.</strong> Lurk opens a new tab with the next
          step by itself.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-2 inline-flex items-center gap-1.5 font-medium text-brand hover:underline"
        >
          <RotateCw className="size-3.5" aria-hidden="true" />
          Already added it? Refresh this page
        </button>
      </div>
    </>
  );
}

/** A sliver of Chrome's extensions page, to show where to click. */
function ChromeBar({ children }: { children: ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className="flex items-center gap-3 overflow-hidden rounded-xl border border-border bg-background px-3 py-2 text-[13px] font-medium"
    >
      {children}
    </div>
  );
}

/** The extension's real Save button (logo + heart in a white pill), as it appears on shop pages. */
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
function ShopPagePicture() {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-2xl border border-border bg-white text-left"
    >
      <div className="flex items-center gap-1.5 border-b border-border bg-secondary/60 px-3 py-2">
        <span className="size-2 rounded-full bg-foreground/15" />
        <span className="size-2 rounded-full bg-foreground/15" />
        <span className="size-2 rounded-full bg-foreground/15" />
        <span className="ml-2 h-4 flex-1 rounded-md bg-white" />
      </div>
      <div className="relative flex gap-4 p-4 pb-16 sm:pb-14">
        <div className="size-20 shrink-0 rounded-xl bg-secondary sm:size-24" />
        <div className="flex-1 space-y-2 pt-1">
          <div className="h-3 w-4/5 rounded bg-foreground/15" />
          <div className="h-3 w-3/5 rounded bg-foreground/10" />
          <div className="mt-3 h-4 w-20 rounded bg-foreground/25" />
          <div className="mt-3 h-7 w-24 rounded-lg bg-foreground/10" />
        </div>
        <div className="absolute bottom-3 right-3 flex items-center gap-2">
          <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-brand-foreground">
            Here
          </span>
          <SaveButtonPicture pulse />
        </div>
      </div>
    </div>
  );
}

function SaveStep() {
  return (
    <>
      <p className="mt-8 flex items-center justify-center gap-2 text-sm font-semibold text-success">
        <Check className="size-4" aria-hidden="true" />
        Lurk is added to Chrome
      </p>
      <Heading
        title="Save your first item"
        lead="Lurk lives on shop pages. Go find something you like and save it with one click."
      />
      <ol className="mt-8 space-y-3">
        <Instruction n={1} title="Open a product in any online shop">
          <p>Any shop works. For example:</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {SHOPS.map((s) => (
              <a
                key={s.name}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full bg-secondary px-3 py-1.5 text-[13px] font-medium text-foreground transition-colors hover:bg-brand-soft hover:text-brand"
              >
                {s.name} ↗
              </a>
            ))}
          </div>
          <p className="mt-2.5">Open the product's own page, not a list of search results.</p>
        </Instruction>
        <Instruction
          n={2}
          title="Find this button in the bottom-right corner"
          picture={<ShopPagePicture />}
        >
          <p>
            The Lurk logo with a heart: <SaveButtonPicture className="mx-1 align-middle" />
          </p>
        </Instruction>
        <Instruction n={3} title="Click it">
          <p>
            That's it, it's saved. A small window lets you add why you want it (optional, but it
            helps Lurk find better options).
          </p>
        </Instruction>
      </ol>
      <div
        role="status"
        className="mt-6 flex items-center justify-center gap-2.5 rounded-[1.5rem] bg-brand-soft px-4 py-3.5 text-[14px] font-medium text-brand"
      >
        <span className="relative flex size-2" aria-hidden="true">
          <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:animate-none" />
          <span className="relative size-2 rounded-full bg-current" />
        </span>
        Waiting for your first item. This page moves on by itself.
      </div>
    </>
  );
}

/** Done: the first item, what happens next, and the way into the wishlist. */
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
          "Lurk is now checking other shops for the same product and similar ones. That takes a few minutes.",
          "Save more the same way: the button is on every product page.",
          "Come back here anytime, or click “Open wishlist” in the window that opens when you save.",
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
