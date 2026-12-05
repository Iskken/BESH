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
      <input className="w-24 rounded border border-stone-300 px-2 py-1" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} />
      <button
        className="rounded bg-violet-700 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50"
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
      {msg && <span className="text-xs text-stone-500">{msg}</span>}
    </div>
  );
}

export function ResetButton() {
  const { pending, msg, run } = useRun();
  return (
    <div className="flex items-center gap-2">
      <button
        className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        disabled={pending}
        onClick={() => confirm("Delete all missions, insights and notifications and re-seed offers?") && run(async () => { await api("/api/admin/reset", {}); return "reset done"; })}
      >
        Reset demo
      </button>
      {msg && <span className="text-xs text-stone-500">{msg}</span>}
    </div>
  );
}

export function TelegramToggle({ configured, enabled }: { configured: boolean; enabled: boolean }) {
  const { pending, run } = useRun();
  if (!configured) return <span className="text-sm text-stone-500">Telegram: not configured (set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID). In-app only.</span>;
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={enabled} disabled={pending} onChange={(e) => run(async () => { await api("/api/admin/telegram", { enabled: e.target.checked }); })} />
      Send Telegram messages (chat ID is hardcoded in env; no linking flow)
    </label>
  );
}
