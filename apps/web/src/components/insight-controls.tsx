"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { api } from "./api-client";

function useRun() {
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

/** Segmented yes/no control, then the plan actions. */
export function InsightButtons({ id, question, answer, canAccept }: { id: string; question: string | null; answer: "yes" | "no" | null; canAccept: boolean }) {
  const { pending, error, run } = useRun();
  const send = (body: object) => run(() => api(`/api/insights/${id}/feedback`, body));
  const seg = (on: boolean) =>
    `flex-1 rounded-full px-3 py-1.5 text-[13px] font-medium transition ${on ? "bg-[var(--glass-strong)] shadow-[inset_0_1px_0_var(--glass-rim),0_1px_3px_rgb(15_30_60/0.15)]" : "secondary hover:text-[var(--ink)]"}`;
  return (
    <div className="space-y-3">
      {question && (
        <div>
          <p className="text-[14px] font-medium">{question}</p>
          <div className="mt-1.5 flex rounded-full bg-[color-mix(in_srgb,var(--ink)_7%,transparent)] p-1" role="radiogroup">
            <button role="radio" aria-checked={answer === "yes"} className={seg(answer === "yes")} disabled={pending} onClick={() => send({ action: "answer", answer: "yes" })}>
              Yes, all of them
            </button>
            <button role="radio" aria-checked={answer === "no"} className={seg(answer === "no")} disabled={pending} onClick={() => send({ action: "answer", answer: "no" })}>
              No, alternatives
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {canAccept && (
          <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => send({ action: "accept" })}>
            Combine into one purchase
          </button>
        )}
        <button className="btn btn-sm" disabled={pending} onClick={() => send({ action: "dismiss" })}>
          Dismiss
        </button>
      </div>
      {error && <p className="text-[13px] text-[var(--red)]">{error}</p>}
    </div>
  );
}

export function ReanalyzeButton() {
  const { pending, run } = useRun();
  return (
    <button className="btn btn-plain btn-sm" disabled={pending} onClick={() => run(() => api("/api/insights", {}))}>
      {pending ? "Analysing…" : "Re-analyse"}
    </button>
  );
}
