import { cn } from "@/lib/utils";

export function Logo({ className, wordmark = true }: { className?: string; wordmark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-bold tracking-tight", className)}>
      <svg viewBox="0 0 64 64" className="size-7 shrink-0" aria-hidden="true">
        <rect width="64" height="64" rx="18" className="fill-brand" />
        <path
          d="M23 17v22a8 8 0 0 0 8 8h12"
          fill="none"
          className="stroke-brand-foreground"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="43" cy="22" r="5" className="fill-brand-foreground" />
      </svg>
      {wordmark ? <span className="text-[17px]">Lurk</span> : <span className="sr-only">Lurk</span>}
    </span>
  );
}
