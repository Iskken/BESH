import { getDb, schema } from "../db";
import { nowIso } from "../ids";
import { runPrompt } from "../llm/run";
import { BUCKETS, fallbackPriorities, prioritizePrompt, type PriorityInput, type PriorityOutput } from "../llm/prompts/agent-prioritize";
import type { AgentContext, Bucket } from "./context";

export { BUCKETS, fallbackPriorities };

/** Cross-item priority: sort every wishlist item into urgent / planned / someday / unsorted from its intent. */

export function priorityInput(ctx: AgentContext, mode: "new" | "all" = "new"): PriorityInput {
  const toSort = mode === "all" ? ctx.items : ctx.items.filter((i) => !i.priority);
  const sorted = mode === "all" ? [] : ctx.items.filter((i) => i.priority);
  return {
    today: ctx.now.slice(0, 10),
    items: toSort.map((i) => ({ missionId: i.missionId, title: i.title, comment: i.comment, savedAt: i.savedAt })),
    ...(sorted.length ? { alreadySorted: sorted.map((i) => ({ title: i.title, bucket: i.priority!.bucket, comment: i.comment })) } : {}),
    memory: ctx.memory.map((m) => `${m.kind}: ${m.content}${m.remindAt ? ` (remind ${m.remindAt.slice(0, 10)})` : ""}`),
    preferences: ctx.preferences.map((p) => `${p.direction} ${p.key}=${p.value} (${p.strength.toFixed(1)})`),
  };
}

/**
 * Sort wishlist items into buckets.
 *  - mode "new" (default, used automatically): only items without a bucket are sorted; existing
 *    buckets are passed as context and never changed, so a new item doesn't reshuffle the list.
 *  - mode "all": full re-sort, only when the user asks ("Re-sort with agent", /sort).
 * Items the user placed by hand always keep their bucket.
 */
export async function prioritize(ctx: AgentContext, mode: "new" | "all" = "new"): Promise<{ output: PriorityOutput; fallbackUsed: boolean }> {
  const input = priorityInput(ctx, mode);
  if (!input.items.length) return { output: { items: [] }, fallbackUsed: false };
  const ids = new Set(input.items.map((i) => i.missionId));
  const r = await runPrompt(prioritizePrompt, input, {
    fallback: () => fallbackPriorities(input),
    postCheck: (o) => {
      const seen = new Set(o.items.map((x) => x.missionId));
      if ([...ids].some((id) => !seen.has(id))) return "missing items";
      if (o.items.some((x) => !ids.has(x.missionId))) return "unknown missionId";
      if (o.items.some((x) => x.deadline != null && !/^\d{4}-\d{2}-\d{2}$/.test(x.deadline))) return "bad deadline format";
      return null;
    },
  });
  // No comment means no intent: always unsorted, whatever the model said.
  const noIntent = new Set(input.items.filter((i) => !(i.comment ?? "").trim()).map((i) => i.missionId));
  const db = await getDb();
  const userSet = new Set(ctx.items.filter((i) => i.priority?.setBy === "user").map((i) => i.missionId));
  for (const x of r.output.items) {
    if (userSet.has(x.missionId)) continue;
    const bucket = noIntent.has(x.missionId) ? "unsorted" : x.bucket;
    const row = { missionId: x.missionId, bucket, reason: x.reason, deadline: x.deadline, setBy: "agent" as const, updatedAt: nowIso() };
    await db.insert(schema.itemPriorities).values(row).onConflictDoUpdate({ target: schema.itemPriorities.missionId, set: row });
  }
  return { output: r.output, fallbackUsed: r.fallbackUsed };
}

/** The user moved an item by hand (e.g. from Telegram). */
export async function setPriorityByUser(missionId: string, bucket: Bucket, reason: string) {
  const db = await getDb();
  const row = { missionId, bucket, reason, deadline: null, setBy: "user" as const, updatedAt: nowIso() };
  await db.insert(schema.itemPriorities).values(row).onConflictDoUpdate({ target: schema.itemPriorities.missionId, set: row });
}
