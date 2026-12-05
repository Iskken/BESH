import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../ids";

/** User memory and learned preferences. */

export interface MemoryInput {
  kind: "fact" | "goal" | "reminder";
  content: string;
  remindAt: string | null;
  missionId: string | null;
  source: "telegram" | "comment" | "action" | "seed";
}

export async function remember(userId: string, m: MemoryInput): Promise<string> {
  const db = await getDb();
  const existing = await db.select().from(schema.userMemory).where(and(eq(schema.userMemory.userId, userId), eq(schema.userMemory.status, "active")));
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const dupe = existing.find((e) => norm(e.content) === norm(m.content));
  if (dupe) {
    await db.update(schema.userMemory).set({ remindAt: m.remindAt ?? dupe.remindAt, updatedAt: nowIso() }).where(eq(schema.userMemory.id, dupe.id));
    return dupe.id;
  }
  const id = newId("mem");
  await db.insert(schema.userMemory).values({ id, userId, ...m, status: "active", createdAt: nowIso(), updatedAt: nowIso() });
  return id;
}

export async function setMemoryStatus(id: string, status: "done" | "forgotten") {
  const db = await getDb();
  await db.update(schema.userMemory).set({ status, updatedAt: nowIso() }).where(eq(schema.userMemory.id, id));
}

export interface PreferenceUpdate {
  key: string;
  value: string;
  direction: "likes" | "avoids";
  strength: number;
  source: string;
  note: string;
}

export interface PreferenceRow {
  direction: "likes" | "avoids";
  strength: number;
  evidence: { at: string; source: string; note: string }[];
}

/**
 * Merge new evidence into a preference. Same direction reinforces (+0.15, capped at 1);
 * the opposite direction weakens it, and flips it once the new signal is stronger.
 */
export function mergePreference(old: PreferenceRow | null, u: PreferenceUpdate, at: string): PreferenceRow {
  const s = Math.min(1, Math.max(0, u.strength));
  const ev = { at, source: u.source, note: u.note };
  if (!old) return { direction: u.direction, strength: round(s), evidence: [ev] };
  const evidence = [...old.evidence, ev].slice(-10);
  if (old.direction === u.direction) return { direction: old.direction, strength: round(Math.min(1, Math.max(old.strength, s) + 0.15)), evidence };
  const left = old.strength - s;
  return left >= 0 ? { direction: old.direction, strength: round(Math.max(0.05, left)), evidence } : { direction: u.direction, strength: round(-left), evidence };
}

const round = (n: number) => Math.round(n * 100) / 100;
const normKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "_");

export async function learnPreference(userId: string, u: PreferenceUpdate): Promise<void> {
  const db = await getDb();
  const key = normKey(u.key);
  const value = u.value.trim().toLowerCase();
  const all = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId));
  const old = all.find((p) => p.key === key && p.value === value) ?? null;
  const merged = mergePreference(old, { ...u, key, value }, nowIso());
  if (old) await db.update(schema.userPreferences).set({ ...merged, updatedAt: nowIso() }).where(eq(schema.userPreferences.id, old.id));
  else await db.insert(schema.userPreferences).values({ id: newId("pref"), userId, key, value, ...merged, updatedAt: nowIso() });
}

/**
 * Learn from what the user did in the app (code, no LLM):
 * accepted offer → likes that retailer/brand/condition; rejected offer → avoids that brand.
 * Each feedback row is learned from once (tracked in settings).
 */
export async function learnFromActions(userId: string): Promise<number> {
  const db = await getDb();
  const markKey = `agent_learned_until:${userId}`;
  const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, markKey));
  const since = mark?.value ?? "";
  const rows = (await db.select().from(schema.feedback).where(eq(schema.feedback.userId, userId))).filter((f) => f.createdAt > since).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const offers = await db.select().from(schema.offers);
  let n = 0;
  for (const f of rows) {
    const p = (f.payload ?? {}) as { offerId?: string; paidAmount?: number };
    const o = p.offerId ? offers.find((x) => x.id === p.offerId) : undefined;
    if (f.action === "reject_offer" && o?.brand) {
      await learnPreference(userId, { key: "brand", value: o.brand, direction: "avoids", strength: 0.3, source: "action", note: `Rejected ${o.title}` });
      n++;
    }
    if (f.action === "accept_offer" && o) {
      await learnPreference(userId, { key: "retailer", value: o.retailer, direction: "likes", strength: 0.3, source: "action", note: `Chose ${o.title}` });
      if (o.condition !== "new") await learnPreference(userId, { key: "condition", value: o.condition, direction: "likes", strength: 0.4, source: "action", note: `Chose a ${o.condition} offer` });
      if (o.brand) await learnPreference(userId, { key: "brand", value: o.brand, direction: "likes", strength: 0.2, source: "action", note: `Chose ${o.title}` });
      n++;
    }
    if (f.action === "not_interested") {
      await learnPreference(userId, { key: "impulse_saves", value: "often_dropped", direction: "likes", strength: 0.2, source: "action", note: "Marked an item as not interested" });
      n++;
    }
  }
  const last = rows[rows.length - 1]?.createdAt;
  if (last) await db.insert(schema.settings).values({ key: markKey, value: last }).onConflictDoUpdate({ target: schema.settings.key, set: { value: last } });
  return n;
}
