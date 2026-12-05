"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { api } from "@/components/api-client";

/** Paste a product URL; the server reads the page, saves it and searches other stores. */
export function TrackForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      try {
        const r = await api<{ missionId: string }>("/api/test/track", { url, comment: comment || null });
        router.push(`/test?m=${r.missionId}`);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };
  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="label" htmlFor="test-url">
        Product page URL
      </label>
      <input
        id="test-url"
        className="field-input w-full"
        type="url"
        required
        placeholder="https://www.konzolstudio.hu/garmin-venu-3-okosora-fekete-010-02784-01-191003"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <input className="field-input w-full" placeholder="Why do you want it? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={pending || !url}>
          {pending ? "Reading the page…" : "Find it elsewhere and track"}
        </button>
        {error && <span className="text-[13px] text-[var(--red)]">{error}</span>}
      </div>
    </form>
  );
}

/** Same as the mission page's Recheck now: rechecks every tracked page, searches again, re-runs. */
export function RecheckButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-3">
      <button
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMsg(null);
            try {
              await api(`/api/missions/${id}/actions`, { action: "recheck" });
              setMsg("Rechecking in the background (~20 s); this page refreshes itself.");
              router.refresh();
            } catch (e) {
              setMsg((e as Error).message);
            }
          })
        }
      >
        {pending ? "Starting…" : "Recheck now"}
      </button>
      {msg && <span className="text-[13px] muted">{msg}</span>}
    </span>
  );
}
