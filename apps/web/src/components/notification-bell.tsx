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
      <button onClick={toggle} className="relative rounded-full p-1.5 hover:bg-stone-100" aria-label="Notifications">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-96 rounded-xl border border-stone-200 bg-white p-2 shadow-lg">
          {items.length === 0 && <p className="p-3 text-sm text-stone-500">No notifications yet. Lurk only pings you when something is worth acting on.</p>}
          <ul className="max-h-96 overflow-auto">
            {items.map((n) => (
              <li key={n.id}>
                <Link href={`/missions/${n.missionId}`} onClick={() => setOpen(false)} className="block rounded-lg p-2 hover:bg-stone-50">
                  <div className="text-sm font-semibold">{n.title}</div>
                  <div className="text-xs text-stone-600">{n.body}</div>
                  <div className="mt-0.5 text-[10px] text-stone-400">{fmt.format(new Date(n.createdAt))}</div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
