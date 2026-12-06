import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { runPrompt } from "../llm/run";
import { profilePrompt, type ProfileInput, type ProfileOutput } from "../llm/prompts/agent-profile";
import { logEvent } from "../log";

/**
 * The agent's own picture of the user (WP: preference learning). Built by reasoning over what the user does, not
 * from accept/reject buttons: a profiler prompt reads observed facts and writes insights that cite them. Code keeps
 * only cited, amount-free statements the user hasn't rejected. Stored in settings `agent_profile:<userId>`; the
 * user's "Not true" list in `agent_profile_rejected:<userId>`.
 */

export interface AgentProfile extends ProfileOutput {
  builtAt: string;
  /** Hash of the facts it was built from: unchanged facts → no rebuild. */
  factsHash: string;
  /** How many facts it was built from. */
  factCount: number;
}

/** Rebuild at most this often per user, and only when the facts changed. */
const REBUILD_EVERY_MIN = Number(process.env.AGENT_PROFILE_MINUTES ?? 20);
const PROFILE_KEY = (u: string) => `agent_profile:${u}`;
const REJECTED_KEY = (u: string) => `agent_profile_rejected:${u}`;

async function getJson<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key)).limit(1);
  try {
    return row ? (JSON.parse(row.value) as T) : fallback;
  } catch {
    return fallback;
  }
}
async function putJson(key: string, value: unknown) {
  const db = await getDb();
  const v = JSON.stringify(value);
  await db.insert(schema.settings).values({ key, value: v }).onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
}

const hostOf = (url: string) => {
  try {
    return url.startsWith("lurk://") ? null : new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};
const daysAgo = (iso: string, now: number) => Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000));
const clip = (s: string | null | undefined, n: number) => (s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null);

/** Everything observable about the user, as facts with IDs the profile must cite. */
export async function collectFacts(userId: string, nowMs = Date.now()): Promise<ProfileInput["facts"]> {
  const db = await getDb();
  const facts: ProfileInput["facts"] = [];
  const missions = await db.select().from(schema.missions).where(eq(schema.missions.userId, userId));
  const captures = new Map((await db.select().from(schema.captures).where(eq(schema.captures.userId, userId))).map((c) => [c.id, c]));
  const prios = new Map((await db.select().from(schema.itemPriorities)).map((p) => [p.missionId, p]));
  const title = new Map<string, string>();

  for (const m of missions.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60)) {
    const c = captures.get(m.captureId);
    if (!c) continue;
    title.set(m.id, c.title);
    const base = { title: clip(c.title, 120), brand: c.brand, shop: hostOf(c.url), priceWhenSaved: c.price, currency: c.currency };
    if (m.state !== "done") {
      const p = prios.get(m.id);
      facts.push({
        id: `item:${m.id}`,
        fact: { ...base, note: clip(c.rawComment, 300), section: p?.bucket ?? "unsorted", movedByUser: p?.setBy === "user", deadline: p?.deadline ?? null, savedDaysAgo: daysAgo(c.createdAt, nowMs) },
      });
    } else if (m.resolution === "bought") {
      facts.push({ id: `bought:${m.id}`, fact: { ...base, paid: m.paidAmount, daysAgo: daysAgo(m.updatedAt, nowMs) } });
    } else if (m.resolution === "not_needed" || m.resolution === "skipped") {
      facts.push({ id: `removed:${m.id}`, fact: { ...base, note: clip(c.rawComment, 200), daysAgo: daysAgo(m.updatedAt, nowMs) } });
    }
  }

  const savings = await getJson<{ goals?: { id: string; name: string; cost: number | null; currency: string }[]; dismissed?: Record<string, string[]>; snoozed?: Record<string, string> }>(`ui_savings:${userId}`, {});
  for (const g of savings.goals ?? []) facts.push({ id: `goal:${g.id}`, fact: { name: clip(g.name, 60), cost: g.cost, currency: g.currency } });
  for (const [id, kinds] of Object.entries(savings.dismissed ?? {})) if (title.has(id)) facts.push({ id: `dismissed:${id}`, fact: { item: clip(title.get(id)!, 80), suggestions: kinds } });
  for (const id of Object.keys(savings.snoozed ?? {})) if (title.has(id)) facts.push({ id: `snoozed:${id}`, fact: { item: clip(title.get(id)!, 80) } });

  const ui = await getJson<{ country?: string; monthlyBudget?: number | null; retailers?: string[]; preferences?: string[] }>(`ui_profile:${userId}`, {});
  if (ui.country) facts.push({ id: "setting:country", fact: ui.country });
  if (ui.monthlyBudget != null) facts.push({ id: "setting:budget", fact: { monthlyBudget: ui.monthlyBudget, currency: "HUF" } });
  if (ui.retailers?.length) facts.push({ id: "setting:shops", fact: ui.retailers.slice(0, 10) });
  if (ui.preferences?.length) facts.push({ id: "setting:preferences", fact: ui.preferences.slice(0, 15) });

  const said = await db
    .select()
    .from(schema.chatMessages)
    .where(and(eq(schema.chatMessages.userId, userId), eq(schema.chatMessages.role, "user")))
    .orderBy(desc(schema.chatMessages.createdAt))
    .limit(20);
  for (const m of said) facts.push({ id: `said:${m.id}`, fact: { text: clip(m.text, 300), daysAgo: daysAgo(m.createdAt, nowMs) } });

  const memory = await db.select().from(schema.userMemory).where(and(eq(schema.userMemory.userId, userId), eq(schema.userMemory.status, "active")));
  for (const m of memory.slice(0, 20)) facts.push({ id: `memory:${m.id}`, fact: { kind: m.kind, content: clip(m.content, 200) } });
  return facts;
}

/** Amounts in model-written text ("20 000 Ft", "$50", "under 30k") are not allowed: prices come from code. */
const MONEY = /(\d[\d\s.,]*\s?(k\b|ft\b|huf|forint|eur|€|\$|usd)|[$€]\s?\d)/i;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Keep only what the facts support, without amounts, and nothing the user rejected. */
export function checkProfile(o: ProfileOutput, factIds: ReadonlySet<string>, rejected: string[]): ProfileOutput {
  // The model sometimes cites "mis_…" for "item:mis_…": accept a bare ID when exactly one fact carries it.
  const byBare = new Map<string, string[]>();
  for (const id of factIds) {
    const bare = id.slice(id.indexOf(":") + 1);
    byBare.set(bare, [...(byBare.get(bare) ?? []), id]);
  }
  const resolve = (id: string) => (factIds.has(id) ? id : byBare.get(id)?.length === 1 ? byBare.get(id)![0]! : null);
  const cite = (ev: string[]) => [...new Set(ev.map(resolve).filter((x): x is string => x !== null))];
  const rej = rejected.map(norm).filter(Boolean);
  const isRejected = (s: string) => rej.some((r) => norm(s) === r || norm(s).includes(r) || r.includes(norm(s)));
  const clean = (s: string) => !MONEY.test(s) && !isRejected(s);
  return {
    summary: clean(o.summary) ? o.summary.trim() : "",
    traits: o.traits.flatMap((t) => {
      const evidence = cite(t.evidence);
      return evidence.length && t.statement.trim() && clean(t.statement) ? [{ ...t, statement: t.statement.trim(), evidence }] : [];
    }),
    brands: {
      likes: o.brands.likes.flatMap((b) => (cite(b.evidence).length && !isRejected(`likes ${b.name}`) ? [{ name: b.name, evidence: cite(b.evidence) }] : [])),
      avoids: o.brands.avoids.flatMap((b) => (cite(b.evidence).length && !isRejected(`avoids ${b.name}`) ? [{ name: b.name, evidence: cite(b.evidence) }] : [])),
    },
    priceSensitivity: cite(o.priceSensitivity.evidence).length
      ? { level: o.priceSensitivity.level, evidence: cite(o.priceSensitivity.evidence) }
      : { level: "unknown", evidence: [] },
    upcoming: o.upcoming.flatMap((u) =>
      cite(u.evidence).length && clean(u.what)
        ? [{ what: u.what.trim(), date: u.date && /^\d{4}-\d{2}-\d{2}$/.test(u.date) && !Number.isNaN(Date.parse(u.date)) ? u.date : null, evidence: cite(u.evidence) }]
        : [],
    ),
    openQuestion: o.openQuestion && clean(o.openQuestion) ? o.openQuestion.trim() : null,
  };
}

export async function loadAgentProfile(userId: string): Promise<AgentProfile | null> {
  return getJson<AgentProfile | null>(PROFILE_KEY(userId), null);
}

/**
 * Rebuild the profile when what the user did changed (at most every REBUILD_EVERY_MIN). Returns the profile and
 * whether it was rebuilt now.
 */
export async function buildProfile(userId: string, opts: { force?: boolean; nowMs?: number } = {}): Promise<{ profile: AgentProfile | null; rebuilt: boolean }> {
  const nowMs = opts.nowMs ?? Date.now();
  const facts = await collectFacts(userId, nowMs);
  const previous = await loadAgentProfile(userId);
  if (!facts.length) return { profile: previous, rebuilt: false };
  // Days-ago counters change daily without anything new happening: hash what the user did, not the clock.
  const factsHash = createHash("sha256")
    .update(JSON.stringify(facts.map((f) => [f.id, JSON.stringify(f.fact).replace(/"(savedDaysAgo|daysAgo)":\d+,?/g, "")])))
    .digest("hex")
    .slice(0, 16);
  if (!opts.force && previous) {
    if (previous.factsHash === factsHash) return { profile: previous, rebuilt: false };
    if (nowMs - Date.parse(previous.builtAt) < REBUILD_EVERY_MIN * 60_000) return { profile: previous, rebuilt: false };
  }
  const rejected = await getJson<string[]>(REJECTED_KEY(userId), []);
  const r = await runPrompt(
    profilePrompt,
    {
      now: new Date(nowMs).toISOString().slice(0, 16) + "Z",
      facts,
      rejected,
      previous: previous ? { summary: previous.summary, traits: previous.traits.map((t) => t.statement) } : null,
    },
    { fallback: () => null as unknown as ProfileOutput },
  );
  // No AI right now: keep the old profile rather than replacing it with nothing.
  if (r.fallbackUsed || !r.output) return { profile: previous, rebuilt: false };
  const ids = new Set(facts.map((f) => f.id));
  const checked = checkProfile(r.output, ids, rejected);
  const profile: AgentProfile = { ...checked, summary: checked.summary || previous?.summary || "", builtAt: new Date(nowMs).toISOString(), factsHash, factCount: facts.length };
  await putJson(PROFILE_KEY(userId), profile);
  logEvent("agent.profile", { userId, facts: facts.length, traits: profile.traits.length, dropped: r.output.traits.length - profile.traits.length, priceSensitivity: profile.priceSensitivity.level });
  return { profile, rebuilt: true };
}

/** "Not true" from the user: drop it now and never assert it again. */
export async function rejectProfileStatement(userId: string, statement: string): Promise<void> {
  const s = statement.trim().slice(0, 300);
  if (!s) return;
  const rejected = await getJson<string[]>(REJECTED_KEY(userId), []);
  if (!rejected.includes(s)) await putJson(REJECTED_KEY(userId), [...rejected, s].slice(-50));
  const p = await loadAgentProfile(userId);
  if (!p) return;
  const isIt = (x: string) => norm(x) === norm(s);
  await putJson(PROFILE_KEY(userId), {
    ...p,
    summary: isIt(p.summary) ? "" : p.summary,
    traits: p.traits.filter((t) => !isIt(t.statement)),
    brands: { likes: p.brands.likes.filter((b) => !isIt(`likes ${b.name}`)), avoids: p.brands.avoids.filter((b) => !isIt(`avoids ${b.name}`)) },
    upcoming: p.upcoming.filter((u) => !isIt(u.what)),
    openQuestion: p.openQuestion && isIt(p.openQuestion) ? null : p.openQuestion,
  });
}

/** The profile as short lines for other prompts (sorting, search plans, check-ins). */
export function profileLines(p: AgentProfile | null): string[] {
  if (!p) return [];
  return [
    ...(p.summary ? [`Profile: ${p.summary}`] : []),
    ...p.traits.map((t) => `${t.statement} (${t.confidence})`),
    ...p.brands.likes.map((b) => `likes brand ${b.name}`),
    ...p.brands.avoids.map((b) => `avoids brand ${b.name}`),
    ...(p.priceSensitivity.level !== "unknown" ? [`price sensitivity: ${p.priceSensitivity.level}`] : []),
    ...p.upcoming.map((u) => `upcoming: ${u.what}${u.date ? ` on ${u.date}` : ""}`),
  ];
}
