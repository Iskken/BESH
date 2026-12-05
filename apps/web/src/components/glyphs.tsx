/** Line glyphs in the SF Symbols spirit, for products without a photo. */

const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export function Glyph({ kind, size = 28 }: { kind: string | null; size?: number }) {
  const p = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true };
  switch (kind) {
    case "screwdriver":
      return (
        <svg {...p}>
          <path {...common} d="M14.2 3.6l6.2 6.2a1.6 1.6 0 010 2.2l-2 2a1.6 1.6 0 01-2.2 0L10 7.8a1.6 1.6 0 010-2.2l2-2a1.6 1.6 0 012.2 0z" />
          <path {...common} d="M10.9 10.9L4.3 17.5M4.3 17.5l-1.4 3.6 3.6-1.4" />
          <path {...common} d="M13.3 6.1l4.6 4.6" opacity=".5" />
        </svg>
      );
    case "drill":
      return (
        <svg {...p}>
          <path {...common} d="M4 6.5h10.5a2 2 0 012 2v1.5a2 2 0 01-2 2H4a1.5 1.5 0 01-1.5-1.5v-2.5A1.5 1.5 0 014 6.5z" />
          <path {...common} d="M16.5 8h2.2M18.7 9.25H22" />
          <path {...common} d="M7 12l-1.2 6.5a1.2 1.2 0 001.2 1.5h3.4a1.2 1.2 0 001.2-1.1L12 12" />
          <path {...common} d="M10.6 14.2h1.1" />
        </svg>
      );
    case "tool_set":
    case "bundle":
      return (
        <svg {...p}>
          <rect {...common} x="2.5" y="8" width="19" height="12" rx="2.5" />
          <path {...common} d="M8.5 8V6a1.5 1.5 0 011.5-1.5h4A1.5 1.5 0 0115.5 6v2" />
          <path {...common} d="M2.5 13h19" />
          <path {...common} d="M10 12v2.2h4V12" />
          {kind === "bundle" && <path {...common} d="M18.5 3v4M16.5 5h4" />}
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <path {...common} d="M3.5 12.6V5a1.5 1.5 0 011.5-1.5h7.6a1.5 1.5 0 011 .44l7 7a1.5 1.5 0 010 2.12l-7.56 7.56a1.5 1.5 0 01-2.12 0l-7-7a1.5 1.5 0 01-.44-1z" />
          <circle {...common} cx="8" cy="8" r="1.4" />
        </svg>
      );
  }
}

const TINTS: Record<string, string> = {
  screwdriver: "from-sky-300/70 to-blue-500/50 text-blue-950 dark:text-sky-50",
  drill: "from-orange-200/80 to-rose-400/50 text-orange-950 dark:text-orange-50",
  tool_set: "from-emerald-200/80 to-teal-500/50 text-emerald-950 dark:text-emerald-50",
  bundle: "from-orange-200/80 to-orange-400/50 text-orange-950 dark:text-orange-50",
};

/** Square product tile: the photo if we have one, else a tinted glass glyph. */
export function ProductTile({ imageUrl, kind, size = 72 }: { imageUrl: string | null; kind: string | null; size?: number }) {
  const tint = TINTS[kind ?? ""] ?? "from-slate-200/80 to-slate-400/50 text-slate-800 dark:text-slate-100";
  return (
    <div
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-[18px] bg-gradient-to-br ${tint} shadow-[inset_0_1px_0_rgb(255_255_255/0.7),inset_0_0_0_1px_rgb(255_255_255/0.25)]`}
      style={{ width: size, height: size }}
    >
      <Glyph kind={kind} size={Math.round(size * 0.46)} />
      {imageUrl && (
        // Shop-hosted photo. It sits over the glyph, so if the shop blocks hotlinking the glyph shows instead
        // (a broken <img> with empty alt paints nothing). No referrer: shops often block foreign referrers.
        <img src={imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 h-full w-full bg-white object-contain p-[8%]" />
      )}
    </div>
  );
}
