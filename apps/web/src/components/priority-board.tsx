"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { format, huf } from "@lurk/shared";
import type { Board, BoardCard } from "@/server/agent/board";

type Bucket = BoardCard["bucket"];

const COLUMNS: { id: Bucket; label: string; hint: string; tone: string }[] = [
  { id: "priority", label: "Priority", hint: "Needed now", tone: "var(--red)" },
  { id: "upcoming", label: "Upcoming", hint: "Tied to a date or occasion", tone: "var(--cobalt)" },
  { id: "deals", label: "Good deals", hint: "Buy when the price is right", tone: "var(--moss)" },
  { id: "later", label: "For later", hint: "Wants, browsing, no rush", tone: "var(--saffron)" },
  { id: "unsorted", label: "Unsorted", hint: "No reason given, so no intent to go on", tone: "var(--ink-3)" },
];

const ft = (n: number) => format(huf(n));
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function daysLeft(deadline: string): string {
  const d = Math.ceil((Date.parse(deadline) - Date.now()) / 86_400_000);
  return d < 0 ? "deadline passed" : d === 0 ? "due today" : `${d} day${d === 1 ? "" : "s"} left`;
}

export function PriorityBoard({ initial, aiLabel }: { initial: Board; aiLabel: string }) {
  const [board, setBoard] = useState(initial);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Bucket | null>(null);

  const post = (body: object, label: string) =>
    start(async () => {
      setBusy(label);
      setError(null);
      try {
        const res = await fetch("/api/priorities", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error?.message ?? `Request failed (${res.status})`);
        setBoard(json);
        if (json.fallbackUsed) setError("The AI didn't answer, so simple rules sorted the list this time.");
      } catch (e) {
        setError(`${(e as Error).message}. Try again.`);
      } finally {
        setBusy(null);
      }
    });

  const move = (missionId: string, bucket: Bucket) => {
    const card = board.cards.find((c) => c.missionId === missionId);
    if (!card || card.bucket === bucket) return;
    // Optimistic: show it in the new column right away.
    setBoard((b) => ({ ...b, cards: b.cards.map((c) => (c.missionId === missionId ? { ...c, bucket, setBy: "user", reason: "Moved by you." } : c)) }));
    post({ action: "move", missionId, bucket }, missionId);
  };

  const byBucket = useMemo(() => {
    const m = new Map<Bucket, BoardCard[]>(COLUMNS.map((c) => [c.id, []]));
    for (const c of board.cards) m.get(c.bucket)!.push(c);
    for (const list of m.values())
      list.sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || b.savedAt.localeCompare(a.savedAt));
    return m;
  }, [board.cards]);

  const unsortedByAgent = board.cards.filter((c) => c.setBy === null).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">{board.userName === "You" ? "Your" : `${board.userName}’s`} list, by priority</h1>
          <p className="max-w-[62ch] text-[15px] secondary">
            The agent compares every item against the others and sorts it by how urgent it is, from the reason you gave when saving it. Drag a card, or use its menu, to
            overrule it. Items you move stay put when the agent re-sorts.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[13px] muted">Sorted by {aiLabel}</span>
          <button className="btn btn-primary" disabled={pending} onClick={() => post({ action: "resort" }, "resort")}>
            {busy === "resort" ? "Sorting…" : "Re-sort with agent"}
          </button>
        </div>
      </div>

      {error && <div className="rounded-[10px] border border-[var(--rust)] px-4 py-2.5 text-[14px] text-[var(--rust)]">{error}</div>}
      {unsortedByAgent > 0 && (
        <div className="rounded-[10px] bg-[var(--sunken)] px-4 py-2.5 text-[14px] secondary">
          {unsortedByAgent} item{unsortedByAgent > 1 ? "s haven't" : " hasn't"} been sorted yet. Press “Re-sort with agent”.
        </div>
      )}

      {/* Five columns don't fit the page width: give each a readable width and scroll sideways if needed. */}
      <div className="-mx-5 overflow-x-auto px-5 pb-2 xl:relative xl:left-1/2 xl:mx-0 xl:w-screen xl:max-w-[1500px] xl:-translate-x-1/2 xl:px-8">
      <div className="grid w-max grid-flow-col auto-cols-[260px] gap-4 xl:w-full xl:auto-cols-fr">
        {COLUMNS.map((col) => {
          const cards = byBucket.get(col.id)!;
          const known = cards.filter((c) => c.savedTotal != null);
          const sum = known.reduce((s, c) => s + (c.best?.total ?? c.savedTotal!), 0);
          const unknown = cards.length - known.length;
          return (
            <section
              key={col.id}
              aria-label={col.label}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(col.id);
              }}
              onDragLeave={() => setOver((o) => (o === col.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/plain");
                if (id) move(id, col.id);
              }}
              className="flex min-w-0 flex-col gap-3 rounded-[14px] border p-3 transition-colors"
              style={{ borderColor: over === col.id ? col.tone : "var(--line)", background: over === col.id ? "var(--sunken)" : "transparent" }}
            >
              <header className="flex flex-col gap-0.5 px-1 pt-1">
                <h2 className="flex items-center gap-2 whitespace-nowrap text-[16px] font-bold">
                  <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col.tone }} />
                  {col.label}
                  <span className="text-[13px] font-medium muted">{cards.length}</span>
                </h2>
                <p className="text-[12.5px] muted">{col.hint}</p>
                {cards.length > 0 && (
                  <p className="num text-[12.5px]" title="Cheapest known total of the identical product, per item">
                    {known.length > 0 ? <span className="font-semibold">{ft(sum)}</span> : null}
                    {unknown > 0 && (
                      <span className="muted">
                        {known.length > 0 ? " + " : ""}
                        {unknown} with unknown price
                      </span>
                    )}
                  </p>
                )}
              </header>
              {cards.length === 0 && <p className="rounded-[10px] border border-dashed border-[var(--line-strong)] px-3 py-6 text-center text-[13px] muted">Nothing here. Drop a card to move it.</p>}
              <ul className="flex flex-col gap-2.5">
                {cards.map((c) => (
                  <Card key={c.missionId} c={c} busy={busy === c.missionId} dragging={dragging === c.missionId} onDrag={setDragging} onMove={move} onRelease={(id) => post({ action: "release", missionId: id }, id)} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      </div>
      <p className="text-[12.5px] muted">
        Column totals add up the cheapest known price of each item (the same product, shipping included). They are separate items, never alternatives added together. Price history is simulated mock data.
      </p>
    </div>
  );
}

function Card({
  c,
  busy,
  dragging,
  onDrag,
  onMove,
  onRelease,
}: {
  c: BoardCard;
  busy: boolean;
  dragging: boolean;
  onDrag: (id: string | null) => void;
  onMove: (id: string, b: Bucket) => void;
  onRelease: (id: string) => void;
}) {
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", c.missionId);
        e.dataTransfer.effectAllowed = "move";
        onDrag(c.missionId);
      }}
      onDragEnd={() => onDrag(null)}
      className="panel flex cursor-grab flex-col gap-2 p-3.5 active:cursor-grabbing"
      style={{ opacity: dragging || busy ? 0.55 : 1 }}
    >
      <Link href={`/missions/${c.missionId}`} className="line-clamp-3 text-[14.5px] font-semibold leading-snug hover:underline" title={c.title}>
        {c.title}
      </Link>
      <div className="flex items-center gap-2">
        <span className="text-[12px] muted">Section</span>
        <select
          aria-label={`Move ${c.title}`}
          value={c.bucket}
          onChange={(e) => onMove(c.missionId, e.target.value as Bucket)}
          className="rounded-[7px] border border-[var(--line)] bg-transparent px-1 py-0.5 text-[12px] secondary"
        >
          {COLUMNS.map((col) => (
            <option key={col.id} value={col.id}>
              {col.label}
            </option>
          ))}
        </select>
      </div>

      {c.comment ? <p className="text-[13px] italic secondary">“{c.comment}”</p> : <p className="text-[13px] muted">No reason given when saved.</p>}

      {c.reason && (
        <p className="flex gap-1.5 text-[13px] leading-snug">
          <span className="shrink-0 font-semibold" style={{ color: c.setBy === "user" ? "var(--ink-2)" : "var(--cobalt)" }}>
            {c.setBy === "user" ? "You:" : "Agent:"}
          </span>
          <span className="secondary">{c.reason}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        {c.deadline && (
          <span className="tag" style={{ color: "var(--red)", borderColor: "currentColor" }}>
            By {day(c.deadline)} · {daysLeft(c.deadline)}
          </span>
        )}
        {c.atLow && (
          <span className="tag" style={{ color: "var(--moss)", borderColor: "currentColor" }}>
            60-day low
          </span>
        )}
        <span className="muted">saved {day(c.savedAt)}</span>
      </div>

      <div className="flex flex-col gap-0.5 border-t border-[var(--line)] pt-2 text-[13px]">
        <span className="num min-w-0" style={{ overflowWrap: "anywhere" }}>
          {c.fromChat ? (
            <span className="muted">Added in chat · no product picked yet</span>
          ) : (
            <>
              {c.savedTotal != null ? ft(c.savedTotal) : c.savedPrice != null ? `${ft(c.savedPrice)} + shipping?` : "Price unknown"}
              {c.savedRetailer && <span className="block text-[12px] muted">at {c.savedRetailer}</span>}
            </>
          )}
        </span>
        {c.saving != null && c.best && (
          <span className="num font-semibold" style={{ color: "var(--moss)" }}>
            {ft(c.saving)} less at {c.best.retailer}
            {c.best.condition !== "new" ? ` (${c.best.condition})` : ""}
          </span>
        )}
      </div>

      {c.setBy === "user" && (
        <button className="self-start text-[12px] link" onClick={() => onRelease(c.missionId)} disabled={busy}>
          Let the agent decide again
        </button>
      )}
    </li>
  );
}
