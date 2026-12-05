import { formatPrice } from "@/lib/wishlist";

/** Minimal sparkline: one line, one dot for today, lowest and highest as text. */
export function PriceChart({ history }: { history: number[] }) {
  const min = Math.min(...history);
  const max = Math.max(...history);
  const span = max - min || 1;
  const W = 600;
  const H = 120;
  const pad = 8;
  const points = history.map((value, i) => {
    const x = history.length > 1 ? (i / (history.length - 1)) * W : W;
    const y = pad + (1 - (value - min) / span) * (H - pad * 2);
    return [x, max === min ? H / 2 : y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const last = points.at(-1) ?? ([W, H / 2] as const);

  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-28 w-full overflow-visible"
        role="img"
        aria-label={`Price over the last ${history.length} weeks, between ${formatPrice(min)} and ${formatPrice(max)}`}
      >
        <polygon points={`0,${H} ${line} ${W},${H}`} className="fill-brand/8" />
        <polyline
          points={line}
          fill="none"
          className="stroke-brand"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle cx={last[0]} cy={last[1]} r="5" className="fill-brand" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-3 flex justify-between text-[13px] text-muted-foreground">
        <span>{history.length} weeks ago</span>
        <span className="tabular-nums">
          Low {formatPrice(min)} · High {formatPrice(max)}
        </span>
        <span>Today</span>
      </figcaption>
    </figure>
  );
}
