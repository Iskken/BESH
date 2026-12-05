"use client";
import { useState, useTransition } from "react";
import { api } from "@/components/api-client";

interface Result {
  url: string;
  store: string;
  title: string;
  tier: string;
  price: number | null;
  shipping: number | null;
  inStock: boolean | null;
  imageUrl: string | null;
  verified: boolean;
  inScope: boolean;
  must: Record<string, string>;
  reasons: string[];
  unknowns: string[];
}
interface Response {
  anchor: { title: string; price: number | null; url: string | null };
  imageUrl: string | null;
  store: string;
  nameSource: string;
  priceRead: boolean;
  priceFromUser: boolean;
  plan: { sameProductQueries: string[]; alternativeQueries: string[]; excludeWords: string[]; productWords: string[]; reason: string } | null;
  run: {
    results: Result[];
    stats: { searchQueries: string[]; candidates: number; verified: number; dropped: Record<string, number>; droppedItems: { url: string; title: string; why: string }[]; ms: number };
  };
}

const ft = (n: number | null) => (n == null ? null : `${n.toLocaleString("hu-HU")} Ft`);
const TIER: Record<string, string> = { exact: "Same product", variant: "Other variant", generation: "Other generation", brand: "Same brand", category: "Other brand" };
const SCOPES = [
  ["exact", "Exactly this product"],
  ["variant", "Same model, any colour/size"],
  ["generation", "Older/newer generation OK"],
  ["brand", "Other models, same brand"],
  ["category", "Any brand"],
] as const;

function Photo({ src, size = 64 }: { src: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="shrink-0 overflow-hidden rounded-md border border-[var(--line)] bg-white" style={{ width: size, height: size }}>
      {src && !broken ? (
        <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-contain" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[11px] muted">no photo</div>
      )}
    </div>
  );
}

/** Benefits are computed here from prices read from store pages (never from the search model). */
function benefits(r: Result, anchorPrice: number | null, cheapest: number | null): { text: string; tone: "good" | "bad" | "plain" }[] {
  const out: { text: string; tone: "good" | "bad" | "plain" }[] = [];
  if (r.verified && r.price != null) {
    if (anchorPrice != null) {
      const diff = anchorPrice - r.price;
      const pct = Math.round((diff / anchorPrice) * 100);
      if (diff > 0) out.push({ text: `${ft(diff)} cheaper (−${pct}%)`, tone: "good" });
      else if (diff < 0) out.push({ text: `${ft(-diff)} more (+${-pct}%)`, tone: "bad" });
      else out.push({ text: "Same price", tone: "plain" });
    }
    if (cheapest != null && r.price === cheapest) out.push({ text: "Cheapest found", tone: "good" });
    if (r.shipping === 0) out.push({ text: "Free shipping", tone: "good" });
  }
  if (r.tier === "exact") out.push({ text: "Same product", tone: "plain" });
  if (r.inStock === true) out.push({ text: "In stock", tone: "good" });
  if (r.inStock === false) out.push({ text: "Out of stock", tone: "bad" });
  return out;
}

function ResultList({ items, anchorPrice, cheapest }: { items: Result[]; anchorPrice: number | null; cheapest: number | null }) {
  return (
    <ul className="rows border-y border-[var(--line)]">
      {items.map((r) => (
        <li key={r.url} className="flex gap-4 py-3">
          <Photo src={r.imageUrl} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2">
              <a href={r.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                {r.store}
              </a>
              {r.tier !== "exact" && <span className="tag">{TIER[r.tier] ?? r.tier}</span>}
            </div>
            <div className="truncate text-[13px]" title={r.title}>
              {r.title}
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {benefits(r, anchorPrice, cheapest).map((b) => (
                <span key={b.text} className={`rounded-full border px-2 py-0.5 text-[11px] ${TONE[b.tone]}`}>
                  {b.text}
                </span>
              ))}
            </div>
            {(r.reasons.length > 0 || r.unknowns.length > 0) && <div className="mt-1 text-[11px] muted">{[...r.reasons, ...r.unknowns].join(" · ")}</div>}
          </div>
          <div className="shrink-0 text-right">
            <div className="num text-[17px] font-semibold">{r.verified ? ft(r.price) : <span className="text-[14px] font-normal muted">price not readable</span>}</div>
            <div className="num text-[12px] muted">{r.verified ? (r.shipping == null ? "+ shipping ?" : r.shipping === 0 ? "free shipping" : `+ ${ft(r.shipping)} shipping`) : "open the store to see"}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

const TONE = { good: "text-[var(--moss)] border-[var(--moss)]", bad: "text-[var(--rust)] border-[var(--rust)]", plain: "muted border-[var(--line)]" };

const isLink = (v: string) => /^https?:\/\/\S+$/i.test(v.trim());

export function SearchUI() {
  /** A product link or a product name. */
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [notThisModel, setNotThisModel] = useState(false);
  /** Your own Google queries, one per line (empty: the agent plans them). */
  const [queries, setQueries] = useState("");
  /** Why you want it: the agent reads this. */
  const [why, setWhy] = useState("");
  const [needName, setNeedName] = useState(false);
  const [seenPrice, setSeenPrice] = useState("");
  const [scope, setScope] = useState("exact");
  const [color, setColor] = useState("must");
  const [must, setMust] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [rankBy, setRankBy] = useState("cheapest");
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [startedAt, setStartedAt] = useState(0);

  // "Not this model" needs room beyond the same model: it widens "exact"/"variant" to any brand.
  const effectiveScope = notThisModel && (scope === "exact" || scope === "variant") ? "category" : scope;
  const link = isLink(query);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setStartedAt(Date.now());
    start(async () => {
      setError(null);
      setData(null);
      try {
        setData(
          await api<Response>("/api/test/search", {
            url: isLink(query) ? query.trim() : null,
            name: isLink(query) ? name.trim() || null : query.trim(),
            seenPrice: seenPrice ? Number(seenPrice) : null,
            scope: effectiveScope,
            excludeSameModel: notThisModel,
            queries: queries.split("\n").map((q) => q.trim()).filter((q) => q.length >= 2).slice(0, 5),
            note: why.trim() || null,
            color: effectiveScope === "exact" ? "must" : color,
            must,
            maxPrice: maxPrice ? Number(maxPrice) : null,
            rankBy,
          }),
        );
        setNeedName(false);
      } catch (err) {
        const msg = (err as Error).message;
        if (/product name/i.test(msg)) setNeedName(true);
        setError(msg);
      }
    });
  };

  const results = data?.run.results ?? [];
  const matches = results.filter((r) => r.inScope !== false);
  const closeMatches = results.filter((r) => r.inScope === false);
  // "Cheapest found" and savings only count results that fit the settings, unless there are none.
  const priced = (matches.length ? matches : results).filter((r) => r.verified && r.price != null).map((r) => r.price!);
  const verifiedPrices = results.filter((r) => r.verified && r.price != null).map((r) => r.price!);
  const cheapest = priced.length ? Math.min(...priced) : null;
  const anchorPrice = data?.anchor.price ?? null;

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="field-input min-w-0 flex-1"
            required
            placeholder="Paste a product link or type a product name, e.g. Garmin Venu 3"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn btn-primary shrink-0" disabled={pending || !query.trim()}>
            {pending ? "Searching…" : "Find alternatives"}
          </button>
        </div>
        <div className={`grid gap-2 ${link ? "sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : ""}`}>
          {link && (
            <input
              className="field-input w-full"
              autoFocus={needName}
              placeholder={needName ? "Product name (needed for this link), e.g. PocketBook Verse Pro Color" : "Product name (optional)"}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
          <input
            className="field-input w-full"
            inputMode="numeric"
            placeholder={link ? "Price you saw, Ft (if the link doesn't show one)" : "Price you saw, Ft (optional, to compare)"}
            value={seenPrice}
            onChange={(e) => setSeenPrice(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <div className="grid gap-2 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="label">How close</span>
            <select className="field-input mt-1 w-full" value={effectiveScope} onChange={(e) => setScope(e.target.value)}>
              {SCOPES.map(([v, l]) => (
                <option key={v} value={v} disabled={notThisModel && (v === "exact" || v === "variant")}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Colour</span>
            <select className="field-input mt-1 w-full" value={effectiveScope === "exact" ? "must" : color} disabled={effectiveScope === "exact"} onChange={(e) => setColor(e.target.value)}>
              <option value="must">Must match</option>
              <option value="prefer">Prefer same</option>
              <option value="any">Any</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Must have (comma-separated)</span>
            <input className="field-input mt-1 w-full" placeholder="e.g. GPS, waterproof" value={must} onChange={(e) => setMust(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="label">Max Ft</span>
              <input className="field-input mt-1 w-full" inputMode="numeric" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value.replace(/\D/g, ""))} />
            </label>
            <label className="block">
              <span className="label">Rank by</span>
              <select className="field-input mt-1 w-full" value={rankBy} onChange={(e) => setRankBy(e.target.value)}>
                <option value="cheapest">Cheapest</option>
                <option value="closest_match">Closest</option>
                <option value="best_value">Best value</option>
              </select>
            </label>
          </div>
        </div>
        <label className="block text-[14px]">
          <span className="label">Why you want it (the agent reads this, like the comment when you save)</span>
          <input className="field-input mt-1 w-full" placeholder="e.g. I want to track my sleep" value={why} onChange={(e) => setWhy(e.target.value)} />
        </label>
        <label className="block text-[14px]">
          <span className="label">Your own search queries, one per line (optional: empty = the agent plans them)</span>
          <textarea
            className="field-input mt-1 w-full"
            rows={3}
            placeholder="Leave empty to let the agent decide"
            value={queries}
            onChange={(e) => setQueries(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" checked={notThisModel} onChange={(e) => setNotThisModel(e.target.checked)} />
          Not this model: show similar products only (other models and brands)
        </label>
        {pending && <p className="text-[13px] muted">Searching the web and checking each store page. This takes 1–2 minutes (started {new Date(startedAt).toLocaleTimeString("hu-HU")}).</p>}
        {error && <p className="text-[13px] text-[var(--red)]">{error}</p>}
      </form>

      {data && (
        <section className="space-y-5">
          {/* What you pasted */}
          <div className="panel flex gap-4 p-4">
            <Photo src={data.imageUrl} size={88} />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] uppercase tracking-wide muted">{data.anchor.url ? `Your link · ${data.store}` : "You searched for"}</div>
              {data.anchor.url ? (
                <a href={data.anchor.url} target="_blank" rel="noreferrer" className="block text-[18px] font-bold leading-snug hover:underline">
                  {data.anchor.title}
                </a>
              ) : (
                <div className="text-[18px] font-bold leading-snug">{data.anchor.title}</div>
              )}
              <div className="num mt-1 text-[20px] font-bold">
                {anchorPrice != null ? ft(anchorPrice) : <span className="text-[15px] font-normal muted">Price unknown: enter “Price you saw” to compare</span>}
                {anchorPrice != null && <span className="ml-2 text-[12px] font-normal muted">{data.priceFromUser ? "(as you entered)" : "(read from the page)"}</span>}
              </div>
            </div>
            {cheapest != null && (
              <div className="shrink-0 text-right">
                <div className="text-[12px] muted">Cheapest found</div>
                <div className="num text-[20px] font-bold text-[var(--moss)]">{ft(cheapest)}</div>
                {anchorPrice != null && cheapest < anchorPrice && <div className="num text-[13px] text-[var(--moss)]">save {ft(anchorPrice - cheapest)}</div>}
              </div>
            )}
          </div>

          <p className="text-[13px] muted">
            {results.length} stores found · {verifiedPrices.length} with a price read from the store page · {(data.run.stats.ms / 1000).toFixed(0)} s
          </p>

          {matches.length > 0 && <ResultList items={matches} anchorPrice={anchorPrice} cheapest={cheapest} />}
          {!matches.length && (
            <p className="text-[14px]">
              No result fits your settings exactly{closeMatches.length ? " — see the close matches below, or widen “How close”." : ". Try widening “How close” or removing must-haves."}
            </p>
          )}
          {closeMatches.length > 0 && (
            <div>
              <h3 className="text-[15px] font-semibold">Close matches (outside your settings)</h3>
              <p className="text-[12px] muted">Found and checked, but not the exact closeness you asked for: each says why.</p>
              <ResultList items={closeMatches} anchorPrice={anchorPrice} cheapest={cheapest} />
            </div>
          )}
          <details className="text-[12px] muted">
            <summary className="cursor-pointer">How it searched</summary>
            {data.plan && (
              <p className="mt-1">
                Agent's plan: {data.plan.reason}
                {data.plan.excludeWords.length ? ` Excluded words: ${data.plan.excludeWords.join(", ")}.` : ""}
                {data.plan.productWords.length ? ` Product words: ${data.plan.productWords.join(", ")}.` : ""}
              </p>
            )}
            <p className="mt-1">Search: {data.run.stats.searchQueries.join(" · ")}</p>
            <p>
              {data.run.stats.candidates} candidates found; dropped: {Object.entries(data.run.stats.dropped).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(", ") || "none"}
            </p>
            {(data.run.stats.droppedItems ?? []).length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {(data.run.stats.droppedItems ?? []).map((d, i) => (
                  <li key={i}>
                    <a href={d.url} target="_blank" rel="noreferrer" className="hover:underline">
                      {d.title.slice(0, 70)}
                    </a>{" "}
                    — {d.why}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </section>
      )}
    </div>
  );
}
