import Link from "next/link";
import { notFound } from "next/navigation";
import type { CandidateView, MissionDetail } from "@lurk/shared";
import { getMissionDetail } from "@/server/views";
import { Chip, RecChip, SourceBadges, StateChip } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";
import { day, money, observed, tagLabel, total } from "@/components/format";
import { ClarifyForm, CommentEditor, MissionActions, OfferActions, RequirementsEditor, ShowAlternatives } from "@/components/mission-controls";

export const dynamic = "force-dynamic";

function OfferCard({ o, missionId, primary, accepted, open }: { o: CandidateView; missionId: string; primary: boolean; accepted: boolean; open: boolean }) {
  return (
    <div className={`rounded-xl border bg-white p-4 ${primary ? "border-emerald-500 ring-1 ring-emerald-500" : "border-stone-200"} ${o.unsuitable ? "opacity-75" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        {primary && <Chip tone="green">Recommended</Chip>}
        {o.unsuitable && <Chip tone="red">Doesn&apos;t meet: {o.failedRequirements.map(tagLabel).join(", ")}</Chip>}
        {!o.unsuitable && o.fit === "unverified" && <Chip tone="amber" title="The listing doesn't say; can never be the primary of a 'buy'.">Unverified: {o.unverifiedRequirements.map(tagLabel).join(", ")}</Chip>}
        {!o.unsuitable && o.fit === "verified" && <Chip tone="green">Meets your must-haves</Chip>}
        <SourceBadges source={o.source} observationSource={o.observationSource} />
      </div>
      <div className="mt-2 font-semibold">{o.title}</div>
      <div className="text-sm text-stone-600">
        {o.retailer} · {o.condition} ·{" "}
        <a href={o.url} target="_blank" rel="noreferrer" className="underline">
          view offer
        </a>
      </div>
      <div className="mt-2 text-sm">
        <span className="font-semibold">{total(o.total)}</span>
        <span className="text-stone-500">
          {" "}
          = {money(o.price)} + shipping {o.shipping == null ? "(unknown)" : money(o.shipping)}
        </span>
      </div>
      <div className="mt-1 text-xs text-stone-500">
        {o.inStock === true ? "in stock" : o.inStock === false ? "out of stock" : "stock unknown"} · observed {observed(o.observedAt)}
        {o.softFit != null && <> · fit {Math.round(o.softFit * 100)}%</>}
      </div>
      {o.tradeoffs.length > 0 && <div className="mt-1 text-xs text-stone-700">Trade-offs: {o.tradeoffs.join("; ")}</div>}
      {o.unknowns.length > 0 && <div className="text-xs text-stone-500">Unknown: {o.unknowns.join("; ")}</div>}
      {open && !o.unsuitable && (
        <div className="mt-2">
          <OfferActions id={missionId} offerId={o.id} accepted={accepted} />
        </div>
      )}
    </div>
  );
}

function Recommendation({ d }: { d: MissionDetail }) {
  const rec = d.recommendation;
  const stale = rec && rec.missionRevision < d.mission.revision;
  if (d.mission.researchStatus === "researching" && !rec) {
    return <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">Researching… we&apos;re reading your reason and comparing offers.</div>;
  }
  if (d.mission.researchStatus === "failed") {
    return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Research failed. Try “Recheck now”.</div>;
  }
  if (!rec) return null;
  const allOffers = [...d.exactOffers, ...d.alternatives];
  const primary = allOffers.find((o) => o.id === rec.primaryOfferId);
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <RecChip type={rec.type} />
        {stale && <Chip tone="blue">Updating…</Chip>}
        {rec.fallbackUsed.length > 0 && (
          <Chip tone="amber" title="The AI step failed or was rejected by a code check; a rule-based fallback was used.">LLM fallback used: {rec.fallbackUsed.join(", ")}</Chip>
        )}
      </div>
      <h2 className="mt-2 text-xl font-semibold">{rec.headline}</h2>
      <p className="mt-1 text-stone-700">{rec.rationale}</p>
      {primary && (
        <p className="mt-2 text-sm">
          Recommended: <b>{primary.title}</b> at <b>{total(primary.total)}</b>
          {d.capture.price && primary.total.missing.length === 0 && rec.type === "substitute" && (
            <span className="text-stone-600"> (vs {money(d.capture.price)} for what you saved)</span>
          )}
        </p>
      )}
      {rec.coolOffUntil && <p className="mt-2 text-sm text-stone-600">Cool-off until {day(rec.coolOffUntil)}. No research until then — open the mission again if you still want it.</p>}
      {d.intent?.clarifyingQuestion && rec.type === "clarify" && (
        <div className="mt-3">
          <ClarifyForm id={d.mission.id} question={d.intent.clarifyingQuestion} />
        </div>
      )}
      {rec.assumptions.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Assumptions</div>
          <ul className="mt-1 list-disc pl-5 text-sm text-stone-600">
            {rec.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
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

  return (
    <main className="space-y-6">
      <AutoRefresh active={m.researchStatus === "researching" || (!!rec && rec.missionRevision < m.revision)} />
      <Link href="/" className="text-sm text-stone-500 underline">← Wishlist</Link>

      <section className="flex gap-5 rounded-xl border border-stone-200 bg-white p-5">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-stone-100">
          {d.capture.imageUrl && <img src={d.capture.imageUrl} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-2">
            <StateChip state={m.state} researchStatus={m.researchStatus} />
            {m.resolution && <Chip>{m.resolution.replace("_", " ")}</Chip>}
          </div>
          <h1 className="mt-1 text-2xl font-bold">{d.capture.title}</h1>
          <p className="text-sm text-stone-600">
            Saved at {money(d.capture.price)} ·{" "}
            <a href={d.capture.url} target="_blank" rel="noreferrer" className="underline">
              original page
            </a>{" "}
            · {day(d.capture.createdAt)}
          </p>
          {d.capture.rawComment ? (
            <blockquote className="mt-2 whitespace-pre-line border-l-4 border-stone-300 pl-3 italic text-stone-700">“{d.capture.rawComment}”</blockquote>
          ) : (
            <p className="mt-2 text-sm text-stone-500">No reason given — comparing the exact product only.</p>
          )}
          {open && (
            <div className="mt-2">
              <CommentEditor id={m.id} revision={m.revision} comment={d.capture.rawComment} mode={d.intent?.mode ?? null} />
            </div>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Recommendation d={d} />
          {noOffers && <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">No suitable offer found in our catalog for these requirements.</div>}
          {anyUnknown && <p className="text-xs text-stone-500">Some shipping costs are unknown. Unknown is not zero: those totals show “+ shipping (unknown)” and never count toward savings.</p>}

          {d.exactOffers.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold">Exact matches</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {d.exactOffers.map((o) => (
                  <OfferCard key={o.id} o={o} missionId={m.id} primary={o.id === rec?.primaryOfferId} accepted={accepted.has(o.id)} open={open} />
                ))}
              </div>
            </section>
          )}

          {d.alternatives.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold">Alternatives</h3>
              {showAlternatives ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {d.alternatives.map((o) => (
                    <OfferCard key={o.id} o={o} missionId={m.id} primary={o.id === rec?.primaryOfferId} accepted={accepted.has(o.id)} open={open} />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-stone-300 p-4 text-sm text-stone-600">
                  <p className="mb-2">You&apos;re tracking this exact product, so {d.alternatives.length} alternatives are hidden.</p>
                  {open && <ShowAlternatives id={m.id} />}
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="font-semibold">What I understood</h3>
            {d.intent ? (
              <>
                <p className="mt-1 text-sm text-stone-700">{d.intent.goal}</p>
                <p className="mt-1 text-xs text-stone-500">
                  {d.intent.intentType.replace(/_/g, " ")} · urgency {d.intent.urgency} · price concern {d.intent.priceConcern}
                  {d.intent.deadline && <> · by {d.intent.deadline}</>}
                </p>
                <div className="mt-3">
                  {open ? (
                    <RequirementsEditor id={m.id} revision={m.revision} requirements={d.requirements} />
                  ) : (
                    <ul className="text-sm">{d.requirements.map((r) => <li key={r.id}>{tagLabel(`${r.key}:${r.value}`)}</li>)}</ul>
                  )}
                </div>
                {d.intent.unknowns.length > 0 && <p className="mt-3 text-xs text-stone-500">Unknown: {d.intent.unknowns.join("; ")}</p>}
              </>
            ) : (
              <p className="mt-1 text-sm text-stone-500">Interpreting…</p>
            )}
          </section>
          <section className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="mb-2 font-semibold">Actions</h3>
            <MissionActions id={m.id} state={m.state} />
          </section>
          {d.feedback.length > 0 && (
            <section className="rounded-xl border border-stone-200 bg-white p-4">
              <h3 className="mb-2 font-semibold">History</h3>
              <ul className="space-y-1 text-xs text-stone-600">
                {d.feedback.slice(0, 10).map((f) => (
                  <li key={f.id}>
                    {observed(f.createdAt)} — {f.action.replace(/_/g, " ")}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
