import Link from "next/link";
import { notFound } from "next/navigation";
import type { CandidateView, MissionDetail } from "@lurk/shared";
import { getMissionDetail } from "@/server/views";
import { guessCategory } from "@/server/pipeline/match";
import { Chip, RecChip, SourceBadges, StateChip } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";
import { day, money, observed, tagLabel } from "@/components/format";
import { ProductTile } from "@/components/glyphs";
import { ProductAbout, ProductFacts } from "@/components/product-facts";
import { ClarifyForm, CommentEditor, MissionActions, OfferActions, RequirementsEditor, ShowAlternatives } from "@/components/mission-controls";

export const dynamic = "force-dynamic";

function FitChip({ o }: { o: CandidateView }) {
  if (o.unsuitable) return <Chip tone="red">Not suitable: {o.failedRequirements.map(tagLabel).join(", ")}</Chip>;
  if (o.fit === "unverified")
    return (
      <Chip tone="orange" title="The listing doesn't say. Never recommended as a buy.">
        Unconfirmed: {o.unverifiedRequirements.map(tagLabel).join(", ")}
      </Chip>
    );
  return <Chip tone="green">Fits your must-haves</Chip>;
}

function OfferCard({ o, missionId, primary, accepted, open }: { o: CandidateView; missionId: string; primary: boolean; accepted: boolean; open: boolean }) {
  return (
    <article
      className={`glass glass-md flex flex-col gap-3 p-4 ${primary ? "glass-strong ring-2 ring-[var(--blue)] ring-offset-0" : ""} ${o.unsuitable ? "opacity-70" : ""}`}
    >
      <div className="flex items-start gap-3">
        <ProductTile imageUrl={null} kind={o.category} size={48} />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold leading-snug">{o.title}</div>
          <div className="text-[13px] secondary">
            {o.retailer} ·{" "}
            <a href={o.url} target="_blank" rel="noreferrer" className="link">
              View offer
            </a>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {primary && <Chip tone="blue">Recommended</Chip>}
        <FitChip o={o} />
        <SourceBadges source={o.source} observationSource={o.observationSource} />
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="num text-[22px] font-semibold tracking-tight">{money(o.total.known)}{o.total.missing.length > 0 && <span className="text-[var(--orange)]"> +?</span>}</div>
          <div className="num text-[12px] muted">
            {money(o.price)} + {o.shipping == null ? <span className="text-[var(--orange)]">shipping unknown</span> : `${money(o.shipping)} shipping`}
          </div>
        </div>
        <div className="text-right text-[12px] muted">
          <div>{o.inStock === true ? "In stock" : o.inStock === false ? "Out of stock" : "Stock unknown"}</div>
          <div className="num">Seen {observed(o.observedAt)}</div>
        </div>
      </div>
      {(o.tradeoffs.length > 0 || o.unknowns.length > 0) && (
        <div className="space-y-0.5 border-t border-[var(--hairline)] pt-2 text-[13px]">
          {o.tradeoffs.length > 0 && (
            <div>
              <span className="muted">Trade-offs: </span>
              {o.tradeoffs.join(", ")}
            </div>
          )}
          {o.unknowns.length > 0 && (
            <div className="muted">Not stated: {o.unknowns.join(", ")}</div>
          )}
        </div>
      )}
      {open && !o.unsuitable && (
        <div className="mt-auto">
          <OfferActions id={missionId} offerId={o.id} accepted={accepted} />
        </div>
      )}
    </article>
  );
}

function Recommendation({ d }: { d: MissionDetail }) {
  const rec = d.recommendation;
  const stale = rec && rec.missionRevision < d.mission.revision;
  if (d.mission.researchStatus === "researching" && !rec) {
    return (
      <section className="glass p-6">
        <Chip tone="blue" dot pulse>
          Researching
        </Chip>
        <h2 className="mt-3 text-[24px] font-semibold tracking-tight">Reading your reason and comparing offers…</h2>
        <p className="mt-1 secondary">This usually takes a few seconds. You can leave this page.</p>
      </section>
    );
  }
  if (d.mission.researchStatus === "failed") {
    return (
      <section className="glass p-6">
        <Chip tone="red">Research failed</Chip>
        <p className="mt-2 secondary">Something went wrong while researching. Try Recheck now.</p>
      </section>
    );
  }
  if (!rec) return null;
  const primary = [...d.exactOffers, ...d.alternatives].find((o) => o.id === rec.primaryOfferId);
  return (
    <section className="glass glass-strong overflow-hidden">
      <div className="grid gap-6 p-6 md:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <RecChip type={rec.type} />
            {stale && (
              <Chip tone="blue" dot pulse>
                Updating
              </Chip>
            )}
            {rec.fallbackUsed.length > 0 && (
              <Chip tone="orange" title="An AI step failed or was rejected by a code check, so a rule-based fallback was used.">
                Fallback used: {rec.fallbackUsed.join(", ")}
              </Chip>
            )}
          </div>
          <h2 className="mt-3 text-[28px] font-bold leading-tight tracking-tight">{rec.headline}</h2>
          <p className="mt-2 max-w-[62ch] text-[16px] secondary">{rec.rationale}</p>
          {rec.coolOffUntil && <p className="mt-3 text-[14px] muted">Cool-off until {day(rec.coolOffUntil)}. No research until then.</p>}
        </div>
        {primary && (
          <div className="rounded-[20px] bg-[color-mix(in_srgb,var(--blue)_10%,transparent)] p-4 md:w-64">
            <div className="label">Our pick</div>
            <div className="num mt-1 text-[32px] font-bold leading-none tracking-tight text-[var(--blue)]">{money(primary.total.known)}</div>
            {primary.total.missing.length > 0 && <div className="text-[12px] text-[var(--orange)]">+ {primary.total.missing.join(", ")} unknown</div>}
            {d.capture.price && rec.type === "substitute" && <div className="num mt-1 text-[13px] muted">vs {money(d.capture.price)} for the one you saved</div>}
            <div className="mt-2 text-[14px] font-medium leading-snug">{primary.title}</div>
            <div className="text-[13px] muted">{primary.retailer}</div>
          </div>
        )}
      </div>
      {d.intent?.clarifyingQuestion && rec.type === "clarify" && (
        <div className="px-6 pb-6">
          <ClarifyForm id={d.mission.id} question={d.intent.clarifyingQuestion} />
        </div>
      )}
      {rec.assumptions.length > 0 && (
        <div className="border-t border-[var(--hairline)] bg-[var(--glass-thin)] px-6 py-4">
          <div className="label">Assumptions</div>
          <ul className="mt-1 space-y-0.5 text-[14px] secondary">
            {rec.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function OfferGroup({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-[19px] font-semibold tracking-tight">{title}</h3>
        {note && <span className="text-[13px] muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

export default async function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = getMissionDetail(id);
  if (!d) notFound();
  const m = d.mission;
  const rec = d.recommendation;
  const open = m.state !== "done";
  const accepted = new Set(d.feedback.filter((f) => f.action === "accept_offer").map((f) => (f.payload as { offerId?: string })?.offerId));
  const exactMode = d.intent?.mode === "exact";
  const showAlternatives = !exactMode || m.alternativesOptIn;
  const noOffers = rec && !["clarify", "skip"].includes(rec.type) && !rec.coolOffUntil && d.exactOffers.length === 0 && d.alternatives.length === 0;
  const anyUnknown = [...d.exactOffers, ...d.alternatives].some((o) => o.total.missing.length > 0);
  const card = (o: CandidateView) => (
    <OfferCard key={o.id} o={o} missionId={m.id} primary={o.id === rec?.primaryOfferId} accepted={accepted.has(o.id)} open={open} />
  );

  return (
    <main className="space-y-6">
      <AutoRefresh active={m.researchStatus === "researching" || (!!rec && rec.missionRevision < m.revision)} />
      <Link href="/" className="btn btn-sm">
        ‹ Wishlist
      </Link>

      <section className="glass flex flex-col gap-5 p-5 sm:flex-row sm:p-6">
        <ProductTile imageUrl={d.capture.imageUrl} kind={guessCategory(d.capture.title)} size={128} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-1.5">
            <StateChip state={m.state} researchStatus={m.researchStatus} />
            {m.resolution && <Chip>{m.resolution.replace("_", " ")}</Chip>}
          </div>
          <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-tight">{d.capture.title}</h1>
          <p className="num text-[14px] secondary">
            Saved at <b className="text-[var(--ink)]">{money(d.capture.price)}</b> on {day(d.capture.createdAt)} ·{" "}
            <a href={d.capture.url} target="_blank" rel="noreferrer" className="link">
              Original page
            </a>
          </p>
          <ProductFacts c={d.capture} />
          {d.capture.rawComment ? (
            <blockquote className="mt-3 whitespace-pre-line text-[17px] leading-snug">“{d.capture.rawComment}”</blockquote>
          ) : (
            <p className="mt-3 text-[15px] muted">No reason given, so we only compare this exact product.</p>
          )}
          {open && (
            <div className="mt-3">
              <CommentEditor id={m.id} revision={m.revision} comment={d.capture.rawComment} mode={d.intent?.mode ?? null} />
            </div>
          )}
          <ProductAbout c={d.capture} />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-8">
          <Recommendation d={d} />
          {noOffers && <div className="glass glass-md p-5 text-[15px] secondary">No suitable offer in our catalog matches these requirements.</div>}

          {d.exactOffers.length > 0 && (
            <OfferGroup title="Same product elsewhere" note={`${d.exactOffers.length} offer${d.exactOffers.length === 1 ? "" : "s"}`}>
              <div className="grid gap-3 md:grid-cols-2">{d.exactOffers.map(card)}</div>
            </OfferGroup>
          )}

          {d.alternatives.length > 0 && (
            <OfferGroup title="Alternatives" note={showAlternatives ? `${d.alternatives.length} that fit` : undefined}>
              {showAlternatives ? (
                <div className="grid gap-3 md:grid-cols-2">{d.alternatives.map(card)}</div>
              ) : (
                <div className="glass glass-md flex flex-wrap items-center justify-between gap-3 p-5">
                  <p className="text-[15px] secondary">You&apos;re tracking this exact product, so {d.alternatives.length} alternatives are hidden.</p>
                  {open && <ShowAlternatives id={m.id} />}
                </div>
              )}
            </OfferGroup>
          )}
          {anyUnknown && <p className="text-[13px] muted">Unknown shipping is never counted as free, so those totals can&apos;t count as savings.</p>}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <section className="glass p-5">
            <h3 className="text-[17px] font-semibold">What I understood</h3>
            {d.intent ? (
              <>
                <p className="mt-1 text-[15px] leading-snug">{d.intent.goal}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Chip>{d.intent.intentType.replace(/_/g, " ")}</Chip>
                  {d.intent.urgency !== "unknown" && <Chip>urgency: {d.intent.urgency}</Chip>}
                  {d.intent.priceConcern !== "unknown" && <Chip>price concern: {d.intent.priceConcern}</Chip>}
                  {d.intent.deadline && <Chip>by {d.intent.deadline}</Chip>}
                </div>
                <div className="mt-4">
                  {open ? (
                    <RequirementsEditor id={m.id} revision={m.revision} requirements={d.requirements} />
                  ) : (
                    <ul className="text-[14px]">
                      {d.requirements.map((r) => (
                        <li key={r.id}>{tagLabel(`${r.key}:${r.value}`)}</li>
                      ))}
                    </ul>
                  )}
                </div>
                {d.intent.unknowns.length > 0 && <p className="mt-3 text-[13px] muted">Unknown: {d.intent.unknowns.join("; ")}</p>}
              </>
            ) : (
              <p className="mt-1 text-[14px] muted">Interpreting…</p>
            )}
          </section>
          <section className="glass p-5">
            <h3 className="mb-3 text-[17px] font-semibold">Mission</h3>
            <MissionActions id={m.id} state={m.state} />
          </section>
          {d.feedback.length > 0 && (
            <details className="glass glass-md p-5">
              <summary className="cursor-pointer text-[15px] font-semibold">History</summary>
              <ul className="mt-2 space-y-1 text-[13px] secondary">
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
