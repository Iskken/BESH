import { Check, ChevronDown, Copy, ExternalLink, Sparkles, Tag } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { isDemo } from "@/lib/demo-api";
import { API, getSession } from "@/lib/store";
import { cn } from "@/lib/utils";

export interface CouponItem {
  code: string;
  discountText: string | null;
  description: string;
  minSpend: number | null;
  currency: string;
  expiresAt: string | null;
  source: string;
  sourceUrl: string;
  verified: boolean;
  active: boolean;
  disableReason: string | null;
}

export interface StoreProgram {
  name: string;
  kind: "loyalty" | "cashback" | "promo";
  description: string;
  url: string;
  store: string;
}

export interface StoreCouponsResult {
  store: string;
  coupons: CouponItem[];
  activeCoupons: CouponItem[];
  programs: StoreProgram[];
  checkedAt: string;
}

/** Normalize a store URL or retailer name into a canonical lookup key matching the backend. */
export function storeKeyOf(url?: string | null, store?: string | null): string {
  if (url) {
    try {
      const u = new URL(url);
      return u.hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      // fall through to store
    }
  }
  const normalized = (store ?? "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (normalized && normalized.includes(".") && !normalized.includes(" ")) {
    return normalized;
  }
  return normalized;
}

/** Fetch active coupons and loyalty/cashback programs grouped by normalized store key. */
export async function fetchStoreCoupons(
  items: Array<{
    url?: string | null;
    store?: string | null;
    title?: string | null;
    price?: number | null;
  }>,
): Promise<Record<string, StoreCouponsResult>> {
  if (isDemo() || items.length === 0) return {};
  try {
    const session = getSession();
    const res = await fetch(`${API}/api/ui/coupons`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(session ? { "X-Lurk-Session": session } : {}),
      },
      body: JSON.stringify({ items }),
      cache: "no-store",
    });
    if (!res.ok) return {};
    const data = (await res.json()) as { byStore?: Record<string, StoreCouponsResult> };
    return data.byStore ?? {};
  } catch {
    return {};
  }
}

function buildBannerLabel(result: StoreCouponsResult): string {
  const cCount = result.activeCoupons.length;
  const pCount = result.programs.length;
  const firstProgram = result.programs[0];

  if (cCount > 0 && pCount > 0) {
    const programPart =
      pCount === 1 && firstProgram ? firstProgram.name : `${pCount} loyalty programs`;
    return `${cCount} ${cCount === 1 ? "coupon" : "coupons"} found · ${programPart}`;
  }
  if (cCount > 0) {
    return `${cCount} ${cCount === 1 ? "coupon" : "coupons"} found`;
  }
  return pCount === 1 && firstProgram
    ? `Loyalty: ${firstProgram.name}`
    : `${pCount} loyalty programs found`;
}

/** Expandable coupon & loyalty summary pill shown below the main item price. */
export function MainCouponBanner({
  result,
  loading = false,
}: {
  result?: StoreCouponsResult | null | undefined;
  loading?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!result || (result.activeCoupons.length === 0 && result.programs.length === 0)) {
    if (loading && !result) {
      return (
        <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden="true" />
          <span>Checking coupons &amp; loyalty…</span>
        </div>
      );
    }
    return null;
  }

  const label = buildBannerLabel(result);

  const handleCopy = (code: string) => {
    navigator.clipboard?.writeText(code)?.catch(() => {});
    setCopiedCode(code);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopiedCode(null), 1500);
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-success/15 px-3 py-1 text-xs font-semibold text-success transition-colors hover:bg-success/20"
      >
        <Tag className="size-3.5" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown
          className={cn("size-3.5 transition-transform", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="mt-2 space-y-2.5 rounded-2xl border bg-surface p-3 text-sm shadow-soft">
          {result.activeCoupons.length > 0 ? (
            <ul className="space-y-2">
              {result.activeCoupons.map((c) => {
                const copied = copiedCode === c.code;
                return (
                  <li key={c.code} className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs font-semibold">
                        {c.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(c.code)}
                        aria-label={copied ? `Copied ${c.code}` : `Copy code ${c.code}`}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        {copied ? (
                          <Check className="size-3.5 text-success" aria-hidden="true" />
                        ) : (
                          <Copy className="size-3.5" aria-hidden="true" />
                        )}
                        <span>{copied ? "Copied" : "Copy"}</span>
                      </button>
                      {c.discountText ? (
                        <span className="text-xs font-semibold text-success">{c.discountText}</span>
                      ) : null}
                      {c.sourceUrl ? (
                        <a
                          href={c.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                        >
                          <span>{c.source || "Source"}</span>
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                    {c.description ? (
                      <p className="text-xs text-muted-foreground">{c.description}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {result.programs.length > 0 ? (
            <ul className="space-y-2 border-t pt-2 first:border-t-0 first:pt-0">
              {result.programs.map((p) => (
                <li key={`${p.name}:${p.url}`} className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">{p.name}</span>
                      {p.url ? (
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand underline-offset-2 hover:underline"
                        >
                          <span>Program details</span>
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                    {p.description ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {p.description}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Non-interactive pill for OptionCard (card itself is an <a>, so never render buttons/links inside). */
export function OptionCouponPill({ result }: { result?: StoreCouponsResult | null | undefined }) {
  if (!result || (result.activeCoupons.length === 0 && result.programs.length === 0)) {
    return null;
  }

  const cCount = result.activeCoupons.length;
  const pCount = result.programs.length;
  const firstProgram = result.programs[0];

  let label: string;
  if (cCount > 0 && pCount > 0) {
    label = cCount === 1 ? "Coupon & loyalty" : "Coupons & loyalty";
  } else if (cCount > 0) {
    label = cCount === 1 ? "Coupon found" : "Coupons found";
  } else {
    label =
      pCount === 1 && firstProgram && firstProgram.name.length <= 24
        ? firstProgram.name
        : "Loyalty program";
  }

  const summaryParts: string[] = [];
  if (cCount > 0) {
    summaryParts.push(
      result.activeCoupons
        .map((c) => (c.discountText ? `${c.code} (${c.discountText})` : c.code))
        .join(", "),
    );
  }
  if (pCount > 0) {
    summaryParts.push(result.programs.map((p) => p.name).join(", "));
  }
  const summary = summaryParts.join(" · ");

  return (
    <div className="mt-1">
      <span
        title={summary}
        className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success"
      >
        <Tag className="size-3" aria-hidden="true" />
        <span>{label}</span>
      </span>
    </div>
  );
}
