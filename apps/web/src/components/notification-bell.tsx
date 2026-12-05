"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { NotificationView } from "@lurk/shared";

const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });

/** In-app notifications (architecture §6.6). Unread = newer than the last time the list was opened. */
export function NotificationBell() {
  const [items, setItems] = useState<NotificationView[]>([]);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string>("");

  useEffect(() => {
    setSeen(localStorage.getItem("lurk.notifications.seen") ?? "");
    let alive = true;
    const load = () =>
      fetch("/api/notifications")
        .then((r) => r.json())
        .then((d) => alive && setItems((d.notifications as NotificationView[]).filter((n) => n.channel === "in_app")))
        .catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const unread = items.filter((n) => n.createdAt > seen).length;
  const toggle = () => {
    setOpen((o) => !o);
    if (!open && items[0]) {
      localStorage.setItem("lurk.notifications.seen", items[0].createdAt);
      setSeen(items[0].createdAt);
    }
  };

  return (
    <div className="relative">
      <button onClick={toggle} className="relative grid h-9 w-9 place-items-center rounded-[8px] text-[var(--ink-2)] transition-colors hover:bg-[var(--sunken)] hover:text-[var(--ink)]" aria-label={`Notifications${unread ? `, ${unread} new` : ""}`} aria-expanded={open}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--cobalt)] px-1 text-[11px] font-bold text-[var(--on-cobalt)]">{unread}</span>}
      </button>
      {open && (
        <div className="popover absolute right-0 z-40 mt-2 w-[min(24rem,calc(100vw-2rem))] p-1.5">
          <div className="px-3 pb-1 pt-2 text-[13px] font-semibold muted">Notifications</div>
          {items.length === 0 && <p className="px-3 pb-3 text-[14px] secondary">Nothing yet. Your agent only pings you when something is worth acting on.</p>}
          <ul className="max-h-96 overflow-auto">
            {items.map((n) => (
              <li key={n.id}>
                <Link href={n.missionId ? `/missions/${n.missionId}` : "/"} onClick={() => setOpen(false)} className="block rounded-[9px] px-3 py-2.5 transition-colors hover:bg-[var(--sunken)]">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="text-[14px] font-semibold leading-snug">{n.title}</div>
                    <div className="shrink-0 text-[12px] muted">{fmt.format(new Date(n.createdAt))}</div>
                  </div>
                  <div className="mt-0.5 text-[13px] leading-snug secondary">{n.body}</div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
