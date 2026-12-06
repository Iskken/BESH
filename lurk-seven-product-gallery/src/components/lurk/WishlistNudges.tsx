import { Link } from "@tanstack/react-router";
import { Pencil, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { Goal } from "@/lib/demo-data";
import { nudgeFor, tomorrow, type Nudge } from "@/lib/nudges";
import { useStore } from "@/lib/store";
import { formatPrice } from "@/lib/wishlist";

import { GlassSheet } from "./GlassSheet";
import { eyebrow, field } from "./ui";

/** At most one nudge per wishlist item, from facts on the item (see lib/nudges.ts for the rules). */
export function WishlistNudges() {
  const { items, savings } = useStore();
  const [goalFor, setGoalFor] = useState<Goal | "new" | null>(null);
  const now = new Date();
  const nudges = items.map((i) => nudgeFor(i, savings, now)).filter((n): n is Nudge => n !== null);

  return (
    <>
      {nudges.length ? (
        <ul aria-label="Suggestions" className="mt-4 space-y-2.5">
          {nudges.map((n) => (
            <NudgeCard key={n.itemId} nudge={n} onAddGoal={() => setGoalFor("new")} />
          ))}
        </ul>
      ) : null}
      <Goals onEdit={(g) => setGoalFor(g)} onAdd={() => setGoalFor("new")} />
      <GoalDialog goal={goalFor} onClose={() => setGoalFor(null)} />
    </>
  );
}

function NudgeCard({ nudge, onAddGoal }: { nudge: Nudge; onAddGoal: () => void }) {
  const { items, profile, demo, dismissNudge, snoozeNudge, skipGoalPrompt } = useStore();
  const item = items.find((i) => i.id === nudge.itemId);
  if (!item) return null;
  // Telegram-connected users get a real reminder from the agent; otherwise the nudge just waits a day.
  const remind = Boolean(profile.telegramConnected) && !demo;
  const action = nudge.action;

  return (
    <li className="animate-rise rounded-[1.25rem] bg-brand-soft p-3.5 sm:p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-brand">
            <Link to="/wishlist/$id" params={{ id: item.id }} className="hover:underline">
              {item.name}
            </Link>
          </p>
          <p className="mt-0.5 text-[15px]">{nudge.text}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {action.type === "view_offer" && action.url ? (
              <Button asChild size="sm" variant="brand">
                <a href={action.url} target="_blank" rel="noopener noreferrer">
                  View offer
                </a>
              </Button>
            ) : action.type === "view_offer" ? (
              <Button asChild size="sm" variant="brand">
                <Link to="/wishlist/$id" params={{ id: item.id }}>
                  View offer
                </Link>
              </Button>
            ) : action.type === "compare" ? (
              <Button asChild size="sm" variant="brand">
                <Link to="/wishlist/$id" params={{ id: item.id }} hash="options">
                  Compare offers
                </Link>
              </Button>
            ) : (
              <Button
                size="sm"
                variant="brand"
                onClick={() => {
                  const until = tomorrow(new Date());
                  const at = new Date(until.getTime() + 10 * 3_600_000); // 10:00 tomorrow
                  snoozeNudge(item.id, until.toISOString(), remind ? at.toISOString() : null);
                  toast(
                    remind
                      ? `I’ll remind you about ${item.name} on Telegram tomorrow.`
                      : `${item.name} stays on your wishlist. I’ll bring it up again tomorrow.`,
                  );
                }}
              >
                {remind ? "Remind me tomorrow" : "Revisit tomorrow"}
              </Button>
            )}
          </div>
          {nudge.offerGoal ? (
            <div className="mt-3 border-t border-brand/15 pt-3">
              <p className="text-sm text-foreground/80">
                Saving for something else? Add a goal to see how this purchase compares.
              </p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="secondary" onClick={onAddGoal}>
                  Add goal
                </Button>
                <Button size="sm" variant="ghost" onClick={skipGoalPrompt}>
                  Skip
                </Button>
              </div>
            </div>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0"
          aria-label={`Dismiss this suggestion about ${item.name}`}
          onClick={() => dismissNudge(item.id, nudge.kind)}
        >
          <X />
        </Button>
      </div>
    </li>
  );
}

function Goals({ onEdit, onAdd }: { onEdit: (g: Goal) => void; onAdd: () => void }) {
  const { savings } = useStore();
  if (!savings.goals.length)
    return (
      <Button size="sm" variant="ghost" className="mt-3 text-muted-foreground" onClick={onAdd}>
        <Plus />
        Add a goal
      </Button>
    );
  return (
    <section aria-labelledby="goals-title" className="mt-4 flex flex-wrap items-center gap-2">
      <h2 id="goals-title" className={eyebrow}>
        Saving for
      </h2>
      {savings.goals.map((g) => (
        <button
          key={g.id}
          type="button"
          onClick={() => onEdit(g)}
          className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-medium shadow-soft transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
          aria-label={`Edit goal ${g.name}`}
        >
          {g.name}
          {g.cost != null ? (
            <span className="tabular-nums text-muted-foreground">
              · {formatPrice(g.cost, g.currency)}
            </span>
          ) : null}
          <Pencil className="size-3 text-muted-foreground" aria-hidden="true" />
        </button>
      ))}
      <Button size="sm" variant="ghost" onClick={onAdd}>
        <Plus />
        Add goal
      </Button>
    </section>
  );
}

function GoalDialog({ goal, onClose }: { goal: Goal | "new" | null; onClose: () => void }) {
  const { profile, saveGoal, removeGoal } = useStore();
  const editing = goal && goal !== "new" ? goal : null;
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const currency = editing?.currency ?? profile.currency ?? "HUF";
  useEffect(() => {
    setName(editing?.name ?? "");
    setCost(editing?.cost != null ? String(editing.cost) : "");
  }, [goal]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <GlassSheet
      open={goal !== null}
      onOpenChange={(open) => !open && onClose()}
      title={editing ? "Edit goal" : "Add a goal"}
      description="Something you're saving for, to see how a purchase compares."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          saveGoal({
            id: editing?.id ?? `goal_${Date.now().toString(36)}`,
            name: name.trim(),
            cost: cost ? Number(cost) : null,
            currency,
          });
          toast.success(editing ? "Goal updated." : "Goal added.");
          onClose();
        }}
        className="space-y-3"
      >
        <div>
          <label htmlFor="goal-name" className="text-sm font-semibold">
            Goal
          </label>
          <input
            id="goal-name"
            autoFocus
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            placeholder="Weekend trip"
            className={`${field} mt-1.5`}
          />
        </div>
        <div>
          <label htmlFor="goal-cost" className="text-sm font-semibold">
            Estimated cost ({currency}){" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <input
            id="goal-cost"
            inputMode="numeric"
            value={cost}
            onChange={(e) => setCost(e.target.value.replace(/[^\d]/g, ""))}
            className={`${field} mt-1.5 tabular-nums`}
          />
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          {editing ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => {
                removeGoal(editing.id);
                toast(`Removed ${editing.name}.`);
                onClose();
              }}
            >
              Remove goal
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {editing ? "Save" : "Add goal"}
            </Button>
          </div>
        </div>
      </form>
    </GlassSheet>
  );
}
