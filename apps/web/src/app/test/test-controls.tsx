"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { api } from "@/components/api-client";

/** Paste a link → find the product at the supported stores. Asks for a name only when we can't read one. */
export function FindForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [needName, setNeedName] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      try {
        const r = await api<{ missionId: string }>("/api/test/track", { url, name: name.trim() || null });
        setNeedName(false);
        router.push(`/test?m=${r.missionId}`);
      } catch (err) {
        const msg = (err as Error).message;
        if (/product name/i.test(msg)) setNeedName(true);
        setError(msg);
      }
    });
  };
  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className="field-input min-w-0 flex-1"
          type="url"
          required
          placeholder="Paste a product link (any store, Amazon, Facebook Marketplace…)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button className="btn btn-primary shrink-0" disabled={pending || !url}>
          {pending ? "Reading…" : "Find alternatives"}
        </button>
      </div>
      {needName && <input className="field-input w-full" autoFocus placeholder="Product name, e.g. Garmin Venu 3" value={name} onChange={(e) => setName(e.target.value)} />}
      {error && <p className="text-[13px] text-[var(--red)]">{error}</p>}
    </form>
  );
}

/** "Start tracking" with its settings. */
export function StartTracking({ missionId, stores }: { missionId: string; stores: { host: string; name: string }[] }) {
  const router = useRouter();
  const [drop, setDrop] = useState(10);
  const [alternatives, setAlternatives] = useState(true);
  const [picked, setPicked] = useState<string[]>(stores.map((s) => s.host));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toggle = (h: string) => setPicked((p) => (p.includes(h) ? p.filter((x) => x !== h) : [...p, h]));
  return (
    <div className="panel space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-[14px]">
          <span className="label">Alert me when a price drops by</span>
          <select className="field-input mt-1 w-full" value={drop} onChange={(e) => setDrop(Number(e.target.value))}>
            {[5, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n}% or more
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 self-end text-[14px]">
          <input type="checkbox" checked={alternatives} onChange={(e) => setAlternatives(e.target.checked)} />
          Also track alternatives (related models)
        </label>
      </div>
      <details>
        <summary className="act cursor-pointer list-none text-[14px]">
          Stores: {picked.length === stores.length ? `all ${stores.length}` : `${picked.length} of ${stores.length}`}
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">
          {stores.map((s) => (
            <label key={s.host} className="flex items-center gap-2">
              <input type="checkbox" checked={picked.includes(s.host)} onChange={() => toggle(s.host)} />
              {s.name}
            </label>
          ))}
        </div>
      </details>
      <div className="flex items-center gap-3">
        <button
          className="btn btn-primary"
          disabled={pending || picked.length === 0}
          onClick={() =>
            start(async () => {
              setError(null);
              try {
                await api("/api/test/start", { missionId, alertDropPercent: drop, alternatives, stores: picked.length === stores.length ? null : picked });
                router.refresh();
              } catch (e) {
                setError((e as Error).message);
              }
            })
          }
        >
          {pending ? "Starting…" : "Start tracking"}
        </button>
        <span className="text-[13px] muted">Prices are rechecked once a day from each store&apos;s own page.</span>
      </div>
      {error && <p className="text-[13px] text-[var(--red)]">{error}</p>}
    </div>
  );
}

/** Recheck every tracked page now and search again. */
export function RecheckButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      className="btn btn-sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await api(`/api/missions/${id}/actions`, { action: "recheck" });
          router.refresh();
        })
      }
    >
      {pending ? "Starting…" : "Recheck now"}
    </button>
  );
}
