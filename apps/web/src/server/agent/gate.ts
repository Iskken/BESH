import type { ChatOutput } from "../llm/prompts/agent-chat";

/**
 * Allow-list gate for chat writes (the code half of the rules in prompts/agent-chat.ts).
 * The model proposes writes; only writes that pass these checks reach the database. Pure function.
 *
 *  - every write must quote the user: `evidence` must appear in the user's recent messages
 *  - adding / removing / editing wishlist items needs the user's own words (evidence) and existing ids
 *  - goals need at least one concrete detail that the user actually said
 *  - reminders are the agent's judgement (no quote needed) but need a valid future time (within a year),
 *    at most one new reminder per turn
 *  - forget / complete / move only touch ids that exist
 */

export interface GateContext {
  /** The current message plus the user's last few messages (for answers to a clarifying question). */
  userTexts: string[];
  nowMs: number;
  memoryIds: ReadonlySet<string>;
  missionIds: ReadonlySet<string>;
  /** Titles already on the wishlist (to block duplicates). */
  wishlistTitles: string[];
}

export interface Rejection {
  what: string;
  why: string;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const tokens = (s: string) => norm(s).split(" ").filter((t) => t.length >= 3 || /\d/.test(t));

/** The evidence must be the user's own words: a normalised substring of what they wrote (at least 2 characters). */
export function quotesUser(evidence: string, userTexts: string[]): boolean {
  const e = norm(evidence);
  if (e.length < 2) return false;
  return userTexts.some((t) => norm(t).includes(e));
}

/** At least one detail, and every detail shares a word (or number) with what the user wrote. */
export function detailsFromUser(details: string[], userTexts: string[]): boolean {
  const said = new Set(userTexts.flatMap(tokens));
  const real = details.map((d) => d.trim()).filter(Boolean);
  return real.length > 0 && real.every((d) => tokens(d).some((t) => said.has(t)));
}

const YEAR = 366 * 86_400_000;

export function gateWrites(o: ChatOutput, g: GateContext): { allowed: ChatOutput; rejected: Rejection[] } {
  const rejected: Rejection[] = [];
  const keep = <T>(what: string, ok: boolean, why: string, x: T): T[] => {
    if (!ok) rejected.push({ what, why });
    return ok ? [x] : [];
  };
  const quoted = (e: string) => quotesUser(e, g.userTexts);

  let reminders = 0;
  const remember = o.remember.flatMap((m) => {
    const what = `${m.kind}: ${m.content}`;
    if (!m.content.trim()) return keep(what, false, "empty", m);
    if (m.kind !== "reminder" && !quoted(m.evidence)) return keep(what, false, "evidence is not the user's words", m);
    if (m.missionId && !g.missionIds.has(m.missionId)) return keep(what, false, "unknown wishlist item", m);
    if (m.kind === "reminder") {
      if (++reminders > 1) return keep(what, false, "only one new reminder per turn", m);
      const t = m.remindAt ? Date.parse(m.remindAt) : NaN;
      if (Number.isNaN(t)) return keep(what, false, "reminder without a time", m);
      if (t <= g.nowMs - 60_000 || t > g.nowMs + YEAR) return keep(what, false, "reminder time is in the past or over a year away", m);
    }
    if (m.kind === "goal" && !detailsFromUser(m.details, g.userTexts)) return keep(what, false, "goal without a concrete detail the user stated", m);
    return [m];
  });


  const preferences = o.preferences.flatMap((p) =>
    keep(`prefers: ${p.direction} ${p.key}=${p.value}`, quoted(p.evidence) && !!p.key.trim() && !!p.value.trim(), "evidence is not the user's words", { ...p, strength: Math.min(0.9, Math.max(0.6, p.strength)) }),
  );
  const priorities = o.priorities.flatMap((p) =>
    keep(`move ${p.missionId} → ${p.bucket}`, g.missionIds.has(p.missionId) && quoted(p.evidence), "unknown item or evidence is not the user's words", p),
  );
  const forget = o.forget.filter((id) => g.memoryIds.has(id) || (rejected.push({ what: `forget ${id}`, why: "unknown memory" }), false));
  const completeReminders = o.completeReminders.filter((id) => g.memoryIds.has(id) || (rejected.push({ what: `complete ${id}`, why: "unknown memory" }), false));

  const existing = new Set(g.wishlistTitles.map(norm));
  const addItems = o.addItems.flatMap((a) =>
    keep(`add: ${a.title}`, !!a.title.trim() && quoted(a.evidence) && !existing.has(norm(a.title)), !a.title.trim() ? "empty title" : existing.has(norm(a.title)) ? "already on the wishlist" : "evidence is not the user's words", a),
  );
  const removeItems = o.removeItems.flatMap((r) => keep(`remove ${r.missionId}`, g.missionIds.has(r.missionId) && quoted(r.evidence), "unknown item or evidence is not the user's words", r));
  const editItems = o.editItems.flatMap((e) =>
    keep(
      `edit ${e.missionId}`,
      g.missionIds.has(e.missionId) && quoted(e.evidence) && (e.deadline == null || /^\d{4}-\d{2}-\d{2}$/.test(e.deadline)),
      "unknown item, bad date, or evidence is not the user's words",
      e,
    ),
  );
  return { allowed: { ...o, remember, preferences, priorities, forget, completeReminders, addItems, removeItems, editItems }, rejected };
}
