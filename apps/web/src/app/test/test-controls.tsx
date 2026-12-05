"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { api } from "@/components/api-client";

/** Paste a product URL; the server reads the page, saves it and searches other stores. */
export function TrackForm({ stores }: { stores: { host: string; name: string; sample: string }[] }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [comment, setComment] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      try {
        const r = await api<{ missionId: string; note: string | null }>("/api/test/track", {
          url,
          comment: comment || null,
          name: name.trim() || null,
          price: price ? Number(price) : null,
        });
        router.push(`/test?m=${r.missionId}${r.note ? `&note=${encodeURIComponent(r.note)}` : ""}`);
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
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <input
          className="field-input w-full"
          placeholder="Product name (optional; needed when we can't read it, e.g. Facebook Marketplace)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="field-input w-full"
          inputMode="numeric"
          placeholder="Price you saw, Ft (optional)"
          value={price}
          onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
        />
      </div>
      <input className="field-input w-full" placeholder="Why do you want it? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={pending || !url}>
          {pending ? "Reading the page…" : "Find it elsewhere and track"}
        </button>
        {error && <span className="text-[13px] text-[var(--red)]">{error}</span>}
      </div>
      <div className="pt-2 text-[13px]">
        <span className="muted">Supported stores (click to try a sample product): </span>
        {stores.map((s, i) => (
          <span key={s.host}>
            <button type="button" className="act text-[13px]" onClick={() => setUrl(s.sample)} title={s.sample}>
              {s.name}
            </button>
            {i < stores.length - 1 ? <span className="muted"> · </span> : null}
          </span>
        ))}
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

interface StoreCheck {
  host: string;
  name: string;
  ok: boolean;
  price: number | null;
  via: string | null;
  error: string | null;
  ms: number;
  note?: string;
}

/** Reads every supported store's sample page right now and shows what came back. */
export function StoreCheckPanel() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ranOn: string; checkedAt: string; stores: StoreCheck[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            try {
              setResult(await api("/api/test/stores"));
            } catch (e) {
              setError((e as Error).message);
            }
          })
        }
      >
        {pending ? "Reading every store page… (~10 s)" : "Check all stores now"}
      </button>
      {error && <span className="ml-3 text-[13px] text-[var(--red)]">{error}</span>}
      {result && (
        <div className="mt-3 text-[13px]">
          <p className="muted">
            {result.stores.filter((s) => s.ok).length}/{result.stores.length} readable, checked from {result.ranOn}
          </p>
          <table className="num mt-1 w-full">
            <tbody>
              {result.stores.map((s) => (
                <tr key={s.host}>
                  <td className="py-0.5">{s.name}</td>
                  <td className={s.ok ? "text-[var(--moss)]" : "text-[var(--red)]"}>{s.ok ? "OK" : "Failed"}</td>
                  <td>{s.ok ? `${s.price?.toLocaleString("hu-HU")} Ft via ${s.via}` : s.error}</td>
                  <td className="muted">{(s.ms / 1000).toFixed(1)} s</td>
                  <td className="muted">{s.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
