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

/** Yes/no question, then the plan actions. */
export function InsightButtons({ id, question, answer, canAccept }: { id: string; question: string | null; answer: "yes" | "no" | null; canAccept: boolean }) {
  const { pending, error, run } = useRun();
  const send = (body: object) => run(() => api(`/api/insights/${id}/feedback`, body));
  return (
    <div className="space-y-3">
      {question && (
        <div>
          <p className="text-[14px] font-medium">{question}</p>
          <div className="segmented mt-1.5" role="radiogroup" aria-label={question}>
            <button role="radio" aria-checked={answer === "yes"} disabled={pending} onClick={() => send({ action: "answer", answer: "yes" })}>
              Yes, all
            </button>
            <button role="radio" aria-checked={answer === "no"} disabled={pending} onClick={() => send({ action: "answer", answer: "no" })}>
              No, alternatives
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        {canAccept && (
          <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => send({ action: "accept" })}>
            Combine into one purchase
          </button>
        )}
        <button className="act act-quiet text-[14px]" disabled={pending} onClick={() => send({ action: "dismiss" })}>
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
    <button className="act text-[14px]" disabled={pending} onClick={() => run(() => api("/api/insights", {}))}>
      {pending ? "Looking…" : "Look again"}
    </button>
  );
}
