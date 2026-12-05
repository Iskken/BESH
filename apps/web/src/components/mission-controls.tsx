"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CAPABILITIES, type RequirementView } from "@lurk/shared";
import { api } from "./api-client";
import { tagLabel } from "./format";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>) =>
    start(async () => {
      setError(null);
      try {
        await fn();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return { pending, error, run };
}

const btn = "rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-50 disabled:opacity-50";
const primaryBtn = "rounded-lg bg-stone-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50";

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null;
}

export function MissionActions({ id, state }: { id: string; state: string }) {
  const { pending, error, run } = useAction();
  const [closing, setClosing] = useState(false);
  const [resolution, setResolution] = useState("bought");
  const [paid, setPaid] = useState("");
  const act = (action: string, extra: object = {}) => run(() => api(`/api/missions/${id}/actions`, { action, ...extra }));
  if (state === "done") return <p className="text-sm text-stone-500">This mission is closed.</p>;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {state === "paused" ? (
          <button className={btn} disabled={pending} onClick={() => act("resume")}>Resume</button>
        ) : (
          <>
            <button className={btn} disabled={pending} onClick={() => act("recheck")} title="Runs the same research a scheduler would; no scheduler is running.">Recheck now</button>
            <button className={btn} disabled={pending} onClick={() => act("pause")}>Pause</button>
          </>
        )}
        <button className={btn} disabled={pending} onClick={() => setClosing((x) => !x)}>Close…</button>
        <button className={btn} disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "not_interested" }))}>Not interested</button>
      </div>
      {closing && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 p-3 text-sm">
          <select className="rounded border border-stone-300 px-2 py-1" value={resolution} onChange={(e) => setResolution(e.target.value)}>
            <option value="bought">I bought it</option>
            <option value="skipped">I decided not to buy</option>
            <option value="not_needed">No longer needed</option>
          </select>
          {resolution === "bought" && (
            <input className="w-32 rounded border border-stone-300 px-2 py-1" placeholder="Paid (Ft)" inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value.replace(/\D/g, ""))} />
          )}
          <button className={primaryBtn} disabled={pending} onClick={() => act("close", { resolution, ...(resolution === "bought" && paid ? { paidAmount: Number(paid) } : {}) })}>
            Close mission
          </button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function CommentEditor({ id, revision, comment, mode }: { id: string; revision: number; comment: string | null; mode: string | null }) {
  const { pending, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(comment ?? "");
  return (
    <div>
      {editing ? (
        <div className="space-y-2">
          <textarea className="w-full rounded-lg border border-stone-300 p-2 text-sm" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <button className={primaryBtn} disabled={pending} onClick={() => run(async () => { await api(`/api/missions/${id}`, { revision, comment: text }, "PATCH"); setEditing(false); })}>Save & re-run</button>
            <button className={btn} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button className="text-sm text-stone-600 underline" onClick={() => setEditing(true)}>Edit reason</button>
          {mode && (
            <label className="flex items-center gap-2 text-sm text-stone-600">
              Compare:
              <select
                className="rounded border border-stone-300 px-2 py-1"
                value={mode}
                disabled={pending}
                onChange={(e) => run(() => api(`/api/missions/${id}`, { revision, mode: e.target.value }, "PATCH"))}
              >
                <option value="exact">this exact product only</option>
                <option value="flexible">suitable alternatives too</option>
                <option value="unclear">not sure</option>
              </select>
            </label>
          )}
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { stated: "you said", inferred: "inferred", user_corrected: "you corrected" };

export function RequirementsEditor({ id, revision, requirements }: { id: string; revision: number; requirements: RequirementView[] }) {
  const { pending, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [newTag, setNewTag] = useState<string>(CAPABILITIES[0]);
  const [newHard, setNewHard] = useState(true);
  const list = requirements.map((r) => ({ key: r.key, value: r.value, hard: r.hard }));
  const save = (next: { key: string; value: string; hard: boolean; confirmed?: boolean }[]) => run(() => api(`/api/missions/${id}`, { revision, requirements: next }, "PATCH"));
  const stated = requirements.filter((r) => r.source === "stated");
  const others = requirements.filter((r) => r.source !== "stated");

  const row = (r: RequirementView, editable: boolean) => {
    const i = requirements.indexOf(r);
    return (
      <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
        <span className="font-medium">{tagLabel(`${r.key}:${r.value}`)}</span>
        <span className={`rounded px-1.5 text-xs ${r.hard ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600"}`}>{r.hard ? "must have" : "nice to have"}</span>
        <span className="text-xs text-stone-500">{SOURCE_LABEL[r.source]}{r.source === "inferred" ? ` · ${Math.round(r.confidence * 100)}%` : ""}</span>
        {r.needsConfirmation && <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">please confirm</span>}
        {editable && (
          <span className="ml-auto flex gap-2 text-xs">
            {r.needsConfirmation && (
              <button className="text-emerald-700 underline" disabled={pending} onClick={() => save(list.map((x, j) => (j === i ? { ...x, confirmed: true } : x)))}>
                confirm
              </button>
            )}
            <button className="underline" disabled={pending} onClick={() => save(list.map((x, j) => (j === i ? { ...x, hard: !x.hard } : x)))}>
              {r.hard ? "make optional" : "make required"}
            </button>
            <button className="text-red-700 underline" disabled={pending} onClick={() => save(list.filter((_, j) => j !== i))}>remove</button>
          </span>
        )}
      </li>
    );
  };

  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">What you said</div>
      <ul className="divide-y divide-stone-100">{stated.length ? stated.map((r) => row(r, true)) : <li className="py-1.5 text-sm text-stone-400">Nothing explicit.</li>}</ul>
      <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-stone-500">What I inferred (you can correct this)</div>
      <ul className="divide-y divide-stone-100">{others.length ? others.map((r) => row(r, true)) : <li className="py-1.5 text-sm text-stone-400">Nothing inferred.</li>}</ul>
      {adding ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <select className="rounded border border-stone-300 px-2 py-1" value={newTag} onChange={(e) => setNewTag(e.target.value)}>
            {CAPABILITIES.map((c) => (
              <option key={c} value={c}>{tagLabel(c)}</option>
            ))}
          </select>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={newHard} onChange={(e) => setNewHard(e.target.checked)} /> must have
          </label>
          <button className={primaryBtn} disabled={pending} onClick={() => { const [key, value] = newTag.split(":"); save([...list, { key, value, hard: newHard }]); setAdding(false); }}>Add & re-run</button>
          <button className={btn} onClick={() => setAdding(false)}>Cancel</button>
        </div>
      ) : (
        <button className="mt-2 text-sm text-stone-600 underline" onClick={() => setAdding(true)}>+ add requirement</button>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function ClarifyForm({ id, question }: { id: string; question: string }) {
  const { pending, error, run } = useAction();
  const [answer, setAnswer] = useState("");
  return (
    <div className="rounded-lg bg-amber-50 p-3">
      <p className="text-sm font-medium text-amber-900">{question}</p>
      <div className="mt-2 flex gap-2">
        <input className="flex-1 rounded border border-amber-300 px-2 py-1 text-sm" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer" />
        <button className={primaryBtn} disabled={pending || !answer.trim()} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "answer_question", answer }))}>Answer</button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

export function OfferActions({ id, offerId, accepted }: { id: string; offerId: string; accepted: boolean }) {
  const { pending, error, run } = useAction();
  return (
    <div className="flex items-center gap-3 text-xs">
      {accepted ? (
        <span className="font-semibold text-emerald-700">✓ You picked this</span>
      ) : (
        <button className="font-medium text-emerald-700 underline" disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "accept_offer", offerId }))}>I'll take this</button>
      )}
      <button className="text-stone-500 underline" disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "reject_offer", offerId }))}>Not for me</button>
      <ErrorText error={error} />
    </div>
  );
}

export function ShowAlternatives({ id }: { id: string }) {
  const { pending, error, run } = useAction();
  return (
    <div>
      <button className={btn} disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "opt_in_alternatives" }))}>
        Show me alternatives too
      </button>
      <ErrorText error={error} />
    </div>
  );
}
