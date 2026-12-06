"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { api } from "./api-client";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const run = (fn: () => Promise<string | void>) =>
    start(async () => {
      try {
        setMsg((await fn()) ?? null);
        router.refresh();
      } catch (e) {
        setMsg((e as Error).message);
      }
    });
  return { pending, msg, run };
}

export function SimulatePrice({ offerId, current }: { offerId: string; current: number }) {
  const [value, setValue] = useState(String(Math.round(current * 0.8)));
  const { pending, msg, run } = useRun();
  return (
    <div className="flex items-center gap-2">
      <input className="field-input num !w-28 !py-1.5 !text-[14px]" aria-label="New price in forints" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} />
      <button
        className="btn btn-primary btn-sm"
        disabled={pending || !value}
        onClick={() =>
          run(async () => {
            const r = await api<{ affectedMissions: string[] }>("/api/admin/simulate-price", { offerId, newPrice: Number(value) });
            return `simulated; re-running ${r.affectedMissions.length} mission(s)`;
          })
        }
      >
        Simulate
      </button>
      {msg && <span className="text-[13px] muted">{msg}</span>}
    </div>
  );
}

export function ResetButton() {
  const { pending, msg, run } = useRun();
  return (
    <div className="flex items-center gap-2">
      <button
        className="btn btn-danger"
        disabled={pending}
        onClick={() => confirm("Delete all missions, insights and notifications and re-seed offers?") && run(async () => { await api("/api/admin/reset", {}); return "reset done"; })}
      >
        Reset demo
      </button>
      {msg && <span className="text-[13px] muted">{msg}</span>}
    </div>
  );
}

export function TelegramToggle({ configured, enabled }: { configured: boolean; enabled: boolean }) {
  const { pending, run } = useRun();
  if (!configured) return <span className="text-[14px] muted">Telegram: not configured (set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID). In-app only.</span>;
  return (
    <label className="flex items-center gap-2 text-[14px]">
      <input type="checkbox" className="h-4 w-4 accent-[var(--cobalt)]" checked={enabled} disabled={pending} onChange={(e) => run(async () => { await api("/api/admin/telegram", { enabled: e.target.checked }); })} />
      Send Telegram messages (chat ID is hardcoded in env; no linking flow)
    </label>
  );
}

const DEMO_TRIGGERS: [string, string][] = [
  ["deadline", "Buy-before date"],
  ["cheaper", "Cheaper elsewhere"],
  ["stock", "Sold out / in stock"],
  ["alternatives", "Alternatives found"],
  ["stale", "Still want it?"],
  ["auto", "What it would send now"],
];

/** Demo: fire a proactive message for this user now (arrives in Telegram and on the website). */
export function DemoNudges({ userId }: { userId: string }) {
  const { pending, msg, run } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {DEMO_TRIGGERS.map(([kind, label]) => (
        <button
          key={kind}
          className="btn btn-sm"
          disabled={pending}
          onClick={() => run(async () => (await api<{ sent: boolean; message: string }>("/api/admin/demo-nudge", { userId, kind })).message)}
        >
          {label}
        </button>
      ))}
      {msg && <span className="text-[13px] muted">{msg}</span>}
    </div>
  );
}
