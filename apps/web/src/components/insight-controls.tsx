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

const small = "rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-stone-50 disabled:opacity-50";

export function InsightButtons({ id, question, answer, canAccept }: { id: string; question: string | null; answer: "yes" | "no" | null; canAccept: boolean }) {
  const { pending, error, run } = useRun();
  const send = (body: object) => run(() => api(`/api/insights/${id}/feedback`, body));
  return (
    <div className="mt-3 space-y-2">
      {question && (
        <div>
          <p className="text-sm font-medium">{question}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <button className={`${small} ${answer === "yes" ? "border-emerald-600 bg-emerald-50" : ""}`} disabled={pending} onClick={() => send({ action: "answer", answer: "yes" })}>
              Yes, I planned to buy them all
            </button>
            <button className={`${small} ${answer === "no" ? "border-stone-900 bg-stone-100" : ""}`} disabled={pending} onClick={() => send({ action: "answer", answer: "no" })}>
              No, they&apos;re alternatives
            </button>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        {canAccept && (
          <button className="rounded-lg bg-violet-700 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50" disabled={pending} onClick={() => send({ action: "accept" })}>
            Combine into one purchase
          </button>
        )}
        <button className={small} disabled={pending} onClick={() => send({ action: "dismiss" })}>Dismiss</button>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

export function ReanalyzeButton() {
  const { pending, run } = useRun();
  return (
    <button className="text-xs text-stone-500 underline disabled:opacity-50" disabled={pending} onClick={() => run(() => api("/api/insights", {}))}>
      {pending ? "Analysing…" : "Re-analyse"}
    </button>
  );
}
