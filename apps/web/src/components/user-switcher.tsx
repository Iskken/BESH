"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** Header dropdown to view the app as another user (demo; there is no login). */
export function UserSwitcher({ users, current }: { users: { id: string; name: string; persona: string | null }[]; current: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (users.length < 2) return null;
  return (
    <label className="flex items-center gap-2 text-[13px] secondary">
      <span className="sr-only">Viewing as</span>
      <select
        aria-label="Viewing as"
        value={current}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            await fetch("/api/user", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: e.target.value }) });
            router.push("/");
            router.refresh();
          })
        }
        className="rounded-[9px] border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--ink)]"
      >
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
            {u.persona ? ` · ${u.persona}` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
