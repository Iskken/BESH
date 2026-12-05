import Link from "next/link";
import { notFound } from "next/navigation";
import type { CandidateView, MissionDetail, TrackedView } from "@lurk/shared";
import { getMissionDetail } from "@/server/views";
import { guessCategory } from "@/server/pipeline/match";
import { MissionStatus, SourceBadges, Status } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";
import { day, money, observed, tagLabel } from "@/components/format";
import { ProductTile } from "@/components/glyphs";
import { ProductAbout, ProductFacts } from "@/components/product-facts";
import { ClarifyForm, CommentEditor, ConfirmSameProduct, MissionActions, OfferActions, RequirementsEditor, ShowAlternatives } from "@/components/mission-controls";

export const dynamic = "force-dynamic";

function Fit({ o }: { o: CandidateView }) {
  if (o.unsuitable) return <span className="text-[var(--red)]">Not suitable: {o.failedRequirements.map(tagLabel).join(", ")}</span>;
  if (o.fit === "unverified")
    return (
      <span className="text-[var(--rust)]" title="The listing doesn't say. Never recommended as a buy.">
        Unconfirmed: {o.unverifiedRequirements.map(tagLabel).join(", ")}
      </span>
    );
  return null;
}

function OfferRow({ o, missionId, primary, accepted, open }: { o: CandidateView; missionId: string; primary: boolean; accepted: boolean; open: boolean }) {
  const notes = [o.tradeoffs.length ? `Trade-offs: ${o.tradeoffs.join(", ")}` : null, o.unknowns.length ? `Not stated: ${o.unknowns.join(", ")}` : null].filter(Boolean);
  return (
    <li className={`group grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 py-3 ${o.unsuitable ? "opacity-60" : ""}`}>
      <div className="min-w-0">
        <div className="font-medium leading-snug">
          <a href={o.url} target="_blank" rel="noreferrer" className="hover:underline">
            {o.title}
          </a>
          {primary && <span className="tag tag-cobalt ml-2 align-middle">Our pick</span>}
          {o.matchConfidence && <MatchTag c={o.matchConfidence} />}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] muted">
          <span>{o.retailer}</span>
          <span>·</span>
          <span>{o.inStock === true ? "In stock" : o.inStock === false ? "Out of stock" : "Stock unknown"}</span>
          <SourceBadges source={o.source} observationSource={o.observationSource} />
        </div>
        {(o.unsuitable || o.fit === "unverified") && (
          <div className="mt-0.5 text-[13px]">
            <Fit o={o} />
          </div>
        )}
        {notes.length > 0 && <div className="mt-0.5 text-[13px] secondary">{notes.join(". ")}</div>}
        {open && o.matchConfidence === "model_variant" && (
          <div className="mt-0.5 text-[13px]">
            <span className="secondary">Likely the same product, confirm? </span>
            <ConfirmSameProduct id={missionId} offerId={o.id} />
          </div>
        )}
        {open && !o.unsuitable && !primary && (
          <div className="row-actions mt-1">
            <OfferActions id={missionId} offerId={o.id} accepted={accepted} />
          </div>
        )}
      </div>
      <div className="text-right" title={`Seen ${observed(o.observedAt)}`}>
        <div className="num font-semibold">{money(o.total.known)}</div>
        <div className="num text-[13px] muted">
          {o.shipping == null ? <span className="text-[var(--rust)]">+ shipping unknown</span> : o.shipping.amount === 0 ? "free shipping" : `incl. ${money(o.shipping)} ship.`}
        </div>
      </div>
    </li>
  );
}

function Recommendation({ d, accepted }: { d: MissionDetail; accepted: Set<string | undefined> }) {
  const rec = d.recommendation;
  const stale = rec && rec.missionRevision < d.mission.revision;
  if (d.mission.researchStatus === "researching" && !rec) {
    return (
      <section className="panel p-6">
        <Status tone="cobalt" live>
          Researching
        </Status>
        <h2 className="mt-2 text-[22px] font-bold tracking-[-0.01em]">Reading your reason and comparing offers</h2>
        <p className="mt-1 secondary">Usually a few seconds. You can leave this page.</p>
      </section>
    );
  }
  if (d.mission.researchStatus === "failed") {
    return (
      <section className="panel p-6">
        <Status tone="red">Research failed</Status>
        <p className="mt-2 secondary">Something went wrong while researching. Try Recheck now.</p>
      </section>
    );
  }
  if (!rec) return null;
  const primary = [...d.exactOffers, ...d.alternatives].find((o) => o.id === rec.primaryOfferId);
  const open = d.mission.state !== "done";
  return (
    <section className="panel">
      <div className={`grid gap-6 p-6 ${primary ? "md:grid-cols-[minmax(0,1fr)_230px]" : ""}`}>
        <div>
          <h2 className="text-[22px] font-bold leading-snug tracking-[-0.01em]">{rec.headline}</h2>
          <p className="mt-2 max-w-[60ch] secondary">{rec.rationale}</p>
          {(stale || rec.fallbackUsed.length > 0 || rec.coolOffUntil) && (
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
              {stale && (
                <Status tone="cobalt" live>
                  Updating
                </Status>
              )}
              {rec.fallbackUsed.length > 0 && (
                <Status tone="rust" title="An AI step failed or was rejected by a code check, so a rule-based fallback was used.">
                  Rule-based fallback: {rec.fallbackUsed.join(", ")}
                </Status>
              )}
              {rec.coolOffUntil && <Status>Cool-off until {day(rec.coolOffUntil)}</Status>}
            </div>
          )}
        </div>
        {primary && (
          <div className="md:border-l md:border-[var(--line)] md:pl-6">
            <div className="num text-[30px] font-bold leading-none tracking-[-0.02em]">
              <span className="marker">{money(primary.total.known)}</span>
            </div>
            {primary.total.missing.length > 0 && <div className="mt-1 text-[13px] text-[var(--rust)]">+ {primary.total.missing.join(", ")} unknown</div>}
            {d.capture.price && primary.total.missing.length === 0 && (
              <div className="num mt-1.5 text-[13px] muted">vs {money(d.capture.price)} for the one you saved</div>
            )}
            <div className="mt-3 text-[14px] font-medium leading-snug">{primary.title}</div>
            <div className="text-[13px] muted">
              {primary.retailer} <SourceBadges source={primary.source} observationSource={primary.observationSource} />
            </div>
            {open && (
              <div className="mt-4">
                <OfferActions id={d.mission.id} offerId={primary.id} accepted={accepted.has(primary.id)} primary />
              </div>
            )}
          </div>
        )}
      </div>
      {d.intent?.clarifyingQuestion && rec.type === "clarify" && (
        <div className="px-6 pb-6">
          <ClarifyForm id={d.mission.id} question={d.intent.clarifyingQuestion} />
        </div>
      )}
      {rec.assumptions.length > 0 && (
        <div className="border-t border-[var(--line)] px-6 py-4 text-[14px]">
          <span className="muted">{rec.assumptions.join(" ")}</span>
        </div>
      )}
    </section>
  );
}

const MATCH: Record<string, { label: string; title: string }> = {
  gtin: { label: "Same barcode", title: "The store page lists the same GTIN/EAN barcode." },
  model_variant: { label: "Likely same", title: "Same brand, model and variant (size, colour, edition) on the store page, but no matching barcode." },
  user_confirmed: { label: "You confirmed", title: "You confirmed this is the same product." },
};

function MatchTag({ c }: { c: string }) {
  const m = MATCH[c];
  return m ? (
    <span className={`tag ml-2 align-middle ${c === "model_variant" ? "" : "tag-cobalt"}`} title={m.title}>
      {m.label}
    </span>
  ) : null;
}

const ROLE: Record<TrackedView["role"], string> = { original: "Your page", exact: "Same product", alternative: "Alternative" };

/** WP10: every store page this mission keeps checking, with the last price read from the page itself. */
function Tracking({ d }: { d: MissionDetail }) {
  if (!d.tracking.length && !d.unverified.length) return null;
  return (
    <Offers title={`Tracking ${d.tracking.length} ${d.tracking.length === 1 ? "store" : "stores"}`} note="Prices are rechecked automatically once a day. Recheck now checks immediately.">
      <ul className="rows mt-2 border-y border-[var(--line)]">
        {d.tracking.map((t) => (
          <li key={t.offerId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 py-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 leading-snug">
                <a href={t.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {t.retailer}
                </a>
                <span className="text-[13px] muted">{ROLE[t.role]}</span>
                {t.role === "exact" && t.matchConfidence && <MatchTag c={t.matchConfidence} />}
                {t.status !== "ok" && (
                  <Status tone={t.status === "broken" ? "red" : "rust"} title={t.lastError ?? undefined}>
                    {t.status === "broken" ? "Page broken" : "Couldn't check"}
                  </Status>
                )}
              </div>
              <div className="mt-0.5 truncate text-[13px] muted" title={t.title}>
                {t.title}
              </div>
            </div>
            <div className="text-right">
              <div className="num font-semibold">{t.price ? money(t.price) : <span className="muted">no price yet</span>}</div>
              <div className="num text-[13px] muted">
                {t.status === "ok"
                  ? t.lastCheckedAt
                    ? `checked ${observed(t.lastCheckedAt)}`
                    : "not checked yet"
                  : t.observedAt
                    ? `last seen ${observed(t.observedAt)}`
                    : "never read"}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {d.unverified.length > 0 && (
        <details className="mt-3">
          <summary className="act cursor-pointer list-none text-[14px]">
            {d.unverified.length} more {d.unverified.length === 1 ? "store" : "stores"} we couldn&apos;t read
          </summary>
          <ul className="mt-2 space-y-1.5 text-[13px]">
            {d.unverified.map((u) => (
              <li key={u.url} className="flex justify-between gap-4">
                <span className="min-w-0">
                  <a href={u.url} target="_blank" rel="noreferrer" className="hover:underline">
                    {u.store}
                  </a>{" "}
                  <span className="muted" title={u.reason}>
                    ({u.reason.split(":")[0].replace(/_/g, " ")})
                  </span>
                </span>
                <span className="num shrink-0 text-right">
                  {u.serpPrice ? money(u.serpPrice) : "?"}
                  <span className="block muted">price from Google Shopping, not confirmed on the store page</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Offers>
  );
}

function Offers({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        {note && <span className="text-[13px] muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

export default async function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await getMissionDetail(id);
  if (!d) notFound();
  const m = d.mission;
  const rec = d.recommendation;
  const open = m.state !== "done";
  const accepted = new Set(d.feedback.filter((f) => f.action === "accept_offer").map((f) => (f.payload as { offerId?: string })?.offerId));
  const exactMode = d.intent?.mode === "exact";
  const showAlternatives = !exactMode || m.alternativesOptIn;
  const noOffers = rec && !["clarify", "skip"].includes(rec.type) && !rec.coolOffUntil && d.exactOffers.length === 0 && d.alternatives.length === 0;
  const row = (o: CandidateView) => (
    <OfferRow key={o.id} o={o} missionId={m.id} primary={o.id === rec?.primaryOfferId} accepted={accepted.has(o.id)} open={open} />
  );

  return (
    <main>
      <AutoRefresh active={m.researchStatus === "researching" || (!!rec && rec.missionRevision < m.revision)} />
      <Link href="/" className="act inline-flex items-center gap-1 text-[14px]">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M15 18l-6-6 6-6" />
        </svg>
        Wishlist
      </Link>

      <header className="mt-5 flex gap-5">
        <ProductTile imageUrl={d.capture.imageUrl} kind={guessCategory(d.capture.title)} size={88} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em]">{d.capture.title}</h1>
          <p className="num mt-1 text-[14px] secondary">
            Saved at <b className="text-[var(--ink)]">{money(d.capture.price)}</b> on {day(d.capture.createdAt)} ·{" "}
            <a href={d.capture.url} target="_blank" rel="noreferrer" className="link">
              Shop page
            </a>
            {(m.state !== "active" || m.researchStatus !== "ready") && (
              <span className="ml-3">
                <MissionStatus state={m.state} researchStatus={m.researchStatus} recType={null} />
              </span>
            )}
          </p>
          <ProductFacts c={d.capture} />
          <ProductAbout c={d.capture} />
        </div>
      </header>

      <section className="mt-6 max-w-[68ch]">
        {d.capture.rawComment ? (
          <blockquote className="whitespace-pre-line text-[17px] leading-relaxed">“{d.capture.rawComment}”</blockquote>
        ) : (
          <p className="secondary">No reason given, so only this exact product is compared.</p>
        )}
        {open && (
          <div className="mt-2">
            <CommentEditor id={m.id} revision={m.revision} comment={d.capture.rawComment} mode={d.intent?.mode ?? null} />
          </div>
        )}
      </section>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-10">
          <Recommendation d={d} accepted={accepted} />
          {noOffers && <p className="secondary">No offer we could verify meets these requirements yet.</p>}

          <Tracking d={d} />

          {d.exactOffers.length > 0 && (
            <Offers title="Same product elsewhere">
              <ul className="rows mt-2 border-y border-[var(--line)]">{d.exactOffers.map(row)}</ul>
            </Offers>
          )}

          {d.alternatives.length > 0 &&
            (showAlternatives ? (
              <Offers title="Alternatives" note="All fit your must-haves unless marked">
                <ul className="rows mt-2 border-y border-[var(--line)]">{d.alternatives.slice(0, 5).map(row)}</ul>
                {d.alternatives.length > 5 && (
                  <details className="group/more">
                    <summary className="act mt-3 cursor-pointer list-none text-[14px] group-open/more:hidden">Show {d.alternatives.length - 5} more</summary>
                    <ul className="rows border-b border-[var(--line)]">{d.alternatives.slice(5).map(row)}</ul>
                  </details>
                )}
              </Offers>
            ) : (
              <p className="secondary">
                You&apos;re tracking this exact product, so {d.alternatives.length} alternatives are hidden. {open && <ShowAlternatives id={m.id} />}
              </p>
            ))}
          {[...d.exactOffers, ...d.alternatives].some((o) => o.total.missing.length > 0) && (
            <p className="text-[13px] muted">Unknown shipping is never counted as free, so those totals can&apos;t count as savings.</p>
          )}
        </div>

        <aside className="space-y-8 text-[14px]">
          <section>
            <h2 className="text-[17px] font-semibold">What I understood</h2>
            {d.intent ? (
              <>
                <p className="mt-1 text-[15px]">{d.intent.goal}</p>
                <p className="mt-1 muted">
                  {[
                    { urgent: "Urgent", soon: "Needed soon", none: "No rush", unknown: null }[d.intent.urgency],
                    { strong: "Price-sensitive", some: "Watching the price", none: "Price no issue", unknown: null }[d.intent.priceConcern],
                    d.intent.deadline ? `by ${d.intent.deadline}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <div className="mt-4">
                  {open ? (
                    <RequirementsEditor id={m.id} revision={m.revision} requirements={d.requirements} />
                  ) : (
                    <ul>
                      {d.requirements.map((r) => (
                        <li key={r.id}>{tagLabel(`${r.key}:${r.value}`)}</li>
                      ))}
                    </ul>
                  )}
                </div>
                {d.intent.unknowns.length > 0 && <p className="mt-3 muted">Unknown: {d.intent.unknowns.join("; ")}</p>}
              </>
            ) : (
              <p className="mt-1 muted">Interpreting…</p>
            )}
          </section>
          <section className="border-t border-[var(--line)] pt-6">
            <MissionActions id={m.id} state={m.state} />
          </section>
          {d.feedback.length > 0 && (
            <details>
              <summary className="act cursor-pointer list-none">History</summary>
              <ul className="mt-2 space-y-1 secondary">
                {d.feedback.slice(0, 12).map((f) => (
                  <li key={f.id} className="flex justify-between gap-3">
                    <span>{f.action.replace(/_/g, " ")}</span>
                    <span className="num muted">{observed(f.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      </div>
    </main>
  );
}
