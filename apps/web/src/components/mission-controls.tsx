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

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="mt-2 text-[13px] text-[var(--red)]">{error}</p> : null;
}

export function MissionActions({ id, state }: { id: string; state: string }) {
  const { pending, error, run } = useAction();
  const [closing, setClosing] = useState(false);
  const [resolution, setResolution] = useState("bought");
  const [paid, setPaid] = useState("");
  const act = (action: string, extra: object = {}) => run(() => api(`/api/missions/${id}/actions`, { action, ...extra }));
  if (state === "done") return <p className="text-[14px] secondary">This mission is closed.</p>;
  return (
    <div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-[14px]">
        {state === "paused" ? (
          <button className="act" disabled={pending} onClick={() => act("resume")}>
            Resume
          </button>
        ) : (
          <>
            <button className="act" disabled={pending} onClick={() => act("recheck")} title="Checks every tracked store page now and searches for new stores. The same job runs automatically once a day.">
              {pending ? "Working…" : "Recheck now"}
            </button>
            <button className="act" disabled={pending} onClick={() => act("pause")}>
              Pause
            </button>
          </>
        )}
        <button className="act" disabled={pending} onClick={() => setClosing((x) => !x)} aria-expanded={closing}>
          Close…
        </button>
        <button className="act act-quiet" disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "not_interested" }))}>
          Not interested
        </button>
      </div>
      {closing && (
        <div className="mt-3 space-y-2">
          <label className="label" htmlFor={`res-${id}`}>
            How did it end?
          </label>
          <select id={`res-${id}`} className="field-input" value={resolution} onChange={(e) => setResolution(e.target.value)}>
            <option value="bought">I bought it</option>
            <option value="skipped">I decided not to buy</option>
            <option value="not_needed">No longer needed</option>
          </select>
          {resolution === "bought" && (
            <input
              className="field-input"
              placeholder="What you paid, in Ft (optional)"
              inputMode="numeric"
              value={paid}
              onChange={(e) => setPaid(e.target.value.replace(/\D/g, ""))}
            />
          )}
          <button
            className="btn btn-primary btn-sm"
            disabled={pending}
            onClick={() => act("close", { resolution, ...(resolution === "bought" && paid ? { paidAmount: Number(paid) } : {}) })}
          >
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
  if (editing) {
    return (
      <div className="space-y-2">
        <textarea className="field-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="Why you want this" />
        <div className="flex items-center gap-4">
          <button
            className="btn btn-primary btn-sm"
            disabled={pending}
            onClick={() =>
              run(async () => {
                await api(`/api/missions/${id}`, { revision, comment: text }, "PATCH");
                setEditing(false);
              })
            }
          >
            Save and re-run
          </button>
          <button className="act act-quiet text-[14px]" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
        <ErrorText error={error} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <button className="act text-[14px]" onClick={() => setEditing(true)}>
        Edit reason
      </button>
      {mode && (
        <div className="segmented" role="radiogroup" aria-label="What to compare">
          {(
            [
              ["exact", "This product"],
              ["flexible", "Alternatives too"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              role="radio"
              aria-checked={mode === value}
              disabled={pending || mode === value}
              onClick={() => run(() => api(`/api/missions/${id}`, { revision, mode: value }, "PATCH"))}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { stated: "you said", inferred: "inferred", user_corrected: "you set" };

export function RequirementsEditor({ id, revision, requirements }: { id: string; revision: number; requirements: RequirementView[] }) {
  const { pending, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [newTag, setNewTag] = useState<string>(CAPABILITIES[0]);
  const [newHard, setNewHard] = useState(true);
  const list = requirements.map((r) => ({ key: r.key, value: r.value, hard: r.hard }));
  const save = (next: { key: string; value: string; hard: boolean; confirmed?: boolean }[]) =>
    run(() => api(`/api/missions/${id}`, { revision, requirements: next }, "PATCH"));
  const stated = requirements.filter((r) => r.source === "stated");
  const others = requirements.filter((r) => r.source !== "stated");

  const row = (r: RequirementView) => {
    const i = requirements.indexOf(r);
    return (
      <li key={r.id} className="py-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{tagLabel(`${r.key}:${r.value}`)}</span>
          <span className={`tag ${r.hard ? "tag-cobalt" : ""}`}>{r.hard ? "Must have" : "Nice to have"}</span>
          {r.needsConfirmation && <span className="status status-rust">Confirm?</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px]">
          <span className="muted">
            {SOURCE_LABEL[r.source]}
            {r.source === "inferred" ? ` · ${Math.round(r.confidence * 100)}% sure` : ""}
          </span>
          {r.needsConfirmation && (
            <button className="act" disabled={pending} onClick={() => save(list.map((x, j) => (j === i ? { ...x, confirmed: true } : x)))}>
              Confirm
            </button>
          )}
          <button className="act font-normal" disabled={pending} onClick={() => save(list.map((x, j) => (j === i ? { ...x, hard: !x.hard } : x)))}>
            {r.hard ? "Make optional" : "Make required"}
          </button>
          <button className="act act-danger font-normal" disabled={pending} onClick={() => save(list.filter((_, j) => j !== i))}>
            Remove
          </button>
        </div>
      </li>
    );
  };

  return (
    <div className={pending ? "opacity-60 transition" : "transition"}>
      <div className="label">You said</div>
      <ul className="rows">{stated.length ? stated.map(row) : <li className="py-2 text-[14px] muted">Nothing specific.</li>}</ul>
      <div className="label mt-4">I inferred</div>
      <ul className="rows">{others.length ? others.map(row) : <li className="py-2 text-[14px] muted">Nothing inferred.</li>}</ul>
      {adding ? (
        <div className="mt-3 space-y-2">
          <select className="field-input" value={newTag} onChange={(e) => setNewTag(e.target.value)} aria-label="Requirement">
            {CAPABILITIES.map((c) => (
              <option key={c} value={c}>
                {tagLabel(c)}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" className="h-4 w-4 accent-[var(--cobalt)]" checked={newHard} onChange={(e) => setNewHard(e.target.checked)} /> Must have
          </label>
          <div className="flex items-center gap-4">
            <button
              className="btn btn-primary btn-sm"
              disabled={pending}
              onClick={() => {
                const [key, value] = newTag.split(":");
                save([...list, { key, value, hard: newHard }]);
                setAdding(false);
              }}
            >
              Add and re-run
            </button>
            <button className="act act-quiet text-[14px]" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button className="act mt-3 text-[14px]" onClick={() => setAdding(true)}>
          Add requirement
        </button>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function ClarifyForm({ id, question }: { id: string; question: string }) {
  const { pending, error, run } = useAction();
  const [answer, setAnswer] = useState("");
  return (
    <form
      className="rounded-[10px] border border-[color-mix(in_srgb,var(--rust)_40%,transparent)] p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (answer.trim()) run(() => api(`/api/missions/${id}/feedback`, { action: "answer_question", answer }));
      }}
    >
      <label htmlFor={`q-${id}`} className="text-[15px] font-semibold">
        {question}
      </label>
      <div className="mt-2 flex gap-2">
        <input id={`q-${id}`} className="field-input" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer" />
        <button type="submit" className="btn btn-primary" disabled={pending || !answer.trim()}>
          Answer
        </button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function OfferActions({ id, offerId, accepted, primary }: { id: string; offerId: string; accepted: boolean; primary?: boolean }) {
  const { pending, error, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
      {accepted ? (
        <span className="status status-moss">Your pick</span>
      ) : (
        <button className={primary ? "btn btn-primary" : "act"} disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "accept_offer", offerId }))}>
          I&apos;ll take this
        </button>
      )}
      <button className="act act-quiet font-normal" disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "reject_offer", offerId }))}>
        Not for me
      </button>
      <ErrorText error={error} />
    </div>
  );
}

export function ShowAlternatives({ id }: { id: string }) {
  const { pending, error, run } = useAction();
  return (
    <div>
      <button className="act text-[14px]" disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "opt_in_alternatives" }))}>
        Show alternatives too
      </button>
      <ErrorText error={error} />
    </div>
  );
}

/** "Likely the same product, confirm?" — the user's yes makes it an exact match. */
export function ConfirmSameProduct({ id, offerId }: { id: string; offerId: string }) {
  const { pending, error, run } = useAction();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <button className="act text-[13px]" disabled={pending} onClick={() => run(() => api(`/api/missions/${id}/feedback`, { action: "confirm_same_product", offerId }))}>
        {pending ? "Confirming…" : "Confirm same product"}
      </button>
      <ErrorText error={error} />
    </span>
  );
}
