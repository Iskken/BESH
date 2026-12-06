import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "../db";
import { nowIso } from "../ids";
import { logEvent } from "../log";
import { discover, REDISCOVER_AFTER_MS } from "../providers/live";
import { runMission } from "../pipeline/mission";
import { notifyPriceDrop, priceDropBaseline } from "../notify";
import { fetchPriceViaApiFallback } from "./api-fallback";
import { fetchProductPage, isNeverFetchHost } from "./fetch";
import { hostOf, nextCheckAt, readingOf, recordObservation, type Reading } from "./store";

/**
 * Background price tracking (architecture §6.8). The daily Vercel Cron and "Recheck now" run the
 * same code. Every function stops cleanly before its deadline and leaves the rest for the next run.
 */

export const STALE_AFTER_FAILURES = 1;
export const BROKEN_AFTER_FAILURES = 5;
const LEASE_MS = 5 * 60 * 1000;
/** Don't start a page fetch with less than this left: a fetch can take up to 10 s, plus the write. */
const FETCH_RESERVE_MS = 12_000;
/** Don't start a discovery with less than this left. */
const DISCOVER_RESERVE_MS = 30_000;
const CONCURRENCY = 4;
const ACTIVE = ["active", "needs_input"] as const;
/**
 * Vercel Hobby runs the cron once a day, so the daily run takes every row due before the NEXT run
 * (~24 h, minus Vercel's up-to-59-min jitter). Without this, a page checked mid-day (Recheck now, a new
 * capture) would be due a few hours after 05:07 and wait almost two days.
 */
export const DAILY_LOOKAHEAD_MS = 22 * 60 * 60 * 1000;

export interface RecheckSummary {
  checked: number;
  changed: number;
  failed: number;
  skippedForDeadline: number;
  missions: string[];
}

export interface RediscoverSummary {
  searched: number;
  newStores: number;
  skippedForDeadline: number;
}

export interface DailySummary {
  checked: number;
  changed: number;
  failed: number;
  newStores: number;
  skippedForDeadline: number;
}

/**
 * Claim due rows atomically (UPDATE … WHERE … RETURNING with SKIP LOCKED) so an overlapping run
 * (cron + Recheck now) never checks the same row twice. Paused and done missions are never checked.
 */
async function claimDue(limit: number, missionId?: string, dueBy?: string) {
  const db = await getDb();
  const now = nowIso();
  const due = dueBy ?? now;
  const lease = new Date(Date.now() + LEASE_MS).toISOString();
  const t = schema.trackedOffers;
  const dueRows = db
    .select({ id: t.id })
    .from(t)
    .innerJoin(schema.missions, eq(schema.missions.id, t.missionId))
    .where(
      and(
        inArray(schema.missions.state, [...ACTIVE]),
        // The daily job only follows missions whose tracking was started; Recheck now works on any.
        missionId ? undefined : eq(schema.missions.tracking, true),
        or(isNull(t.claimedUntil), lt(t.claimedUntil, now)),
        // Recheck now: every tracked row of that mission. Cron: rows whose time has come.
        missionId ? eq(t.missionId, missionId) : sql`${t.nextCheckAt} <= ${due}`,
      ),
    )
    .orderBy(asc(t.nextCheckAt))
    .limit(limit)
    .for("update", { skipLocked: true });
  return db.update(t).set({ claimedUntil: lease }).where(inArray(t.id, dueRows)).returning();
}

async function pool<T>(items: T[], n: number, work: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await work(items[i++]);
  }));
}

/**
 * Recheck tracked store pages that are due (or every tracked page of `missionId`).
 * Writes an observation only on a change (or when the last one is > 24 h old). A failure never
 * writes a price: it bumps fail_count (stale after 1, broken after 5) and the UI shows "last seen".
 * Affected missions are re-run through the normal pipeline (revision guard, decision table,
 * notification dedupe, 10 % price-drop rule).
 */
export async function recheckDue(limit: number, deadlineMs: number, missionId?: string, opts: { lookaheadMs?: number } = {}): Promise<RecheckSummary> {
  const sum: RecheckSummary = { checked: 0, changed: 0, failed: 0, skippedForDeadline: 0, missions: [] };
  const db = await getDb();
  const rows = await claimDue(limit, missionId, opts.lookaheadMs ? new Date(Date.now() + opts.lookaheadMs).toISOString() : undefined);
  if (!rows.length) return sum;
  const offers = new Map(
    (await db.select().from(schema.offers).where(inArray(schema.offers.id, [...new Set(rows.map((r) => r.offerId))]))).map((o) => [o.id, o]),
  );
  /** Price-drop baselines are taken BEFORE the first change for a mission. */
  const baselines = new Map<string, number | null>();
  const affected = new Set<string>();

  await pool(rows, CONCURRENCY, async (row) => {
    const offer = offers.get(row.offerId);
    if (!offer) return;
    if (deadlineMs - Date.now() < FETCH_RESERVE_MS) {
      sum.skippedForDeadline++;
      await db.update(schema.trackedOffers).set({ claimedUntil: null }).where(eq(schema.trackedOffers.id, row.id));
      return;
    }
    const page = await fetchProductPage(offer.canonicalUrl ?? offer.url, { etag: row.etag, lastModified: row.lastModified });
    sum.checked++;
    const now = nowIso();
    let reading: Reading | null = null;
    if (!page.ok) {
      const targetUrl = offer.canonicalUrl ?? offer.url;
      const fallbackEligible = page.reason === "blocked" || page.reason === "no_product_data" || page.reason === "timeout" || page.reason === "error";
      if (fallbackEligible && !isNeverFetchHost(hostOf(targetUrl))) {
        const fb = await fetchPriceViaApiFallback(targetUrl, offer.title).catch(() => null);
        if (fb) {
          reading = fb.reading;
          logEvent("live.recheck_fallback", { offerId: offer.id, via: fb.sourceLabel, reason: page.reason });
        }
      }
      if (!reading) {
        const failCount = row.failCount + 1;
        const status = failCount >= BROKEN_AFTER_FAILURES ? "broken" : failCount >= STALE_AFTER_FAILURES ? "stale" : "ok";
        await db
          .update(schema.trackedOffers)
          .set({ failCount, status, lastError: `${page.reason}: ${page.detail}`, lastCheckedAt: now, nextCheckAt: nextCheckAt(), claimedUntil: null })
          .where(eq(schema.trackedOffers.id, row.id));
        sum.failed++;
        if (row.status !== status) affected.add(row.missionId);
        logEvent("live.recheck_failed", { offerId: offer.id, reason: page.reason });
        return;
      }
    } else {
      reading = page.notModified ? null : readingOf(page.product);
      if (page.notModified) {
        // 304: unchanged. Re-confirm the last reading only if it's older than 24 h (recordObservation decides).
        const [last] = await db.select().from(schema.priceObservations).where(eq(schema.priceObservations.offerId, offer.id)).orderBy(desc(schema.priceObservations.seq)).limit(1);
        reading = last ? { price: last.price, shipping: last.shipping, inStock: last.inStock } : null;
      }
    }
    if (reading) {
      if (!baselines.has(row.missionId)) baselines.set(row.missionId, await priceDropBaseline(row.missionId));
      const r = await recordObservation(offer.id, reading, offer.source === "captured" ? "captured" : "live");
      if (r.changed) {
        sum.changed++;
        affected.add(row.missionId);
      }
    }
    if (row.status !== "ok") affected.add(row.missionId);
    await db
      .update(schema.trackedOffers)
      .set({
        status: "ok",
        failCount: 0,
        lastError: null,
        lastCheckedAt: now,
        nextCheckAt: nextCheckAt(),
        claimedUntil: null,
        ...(!page.ok || page.notModified ? {} : { etag: page.etag, lastModified: page.lastModified }),
      })
      .where(eq(schema.trackedOffers.id, row.id));
  });

  // Re-run affected missions through the normal pipeline, then apply the price-drop rule.
  for (const id of affected) {
    if (deadlineMs - Date.now() < FETCH_RESERVE_MS) break;
    const [m] = await db.select().from(schema.missions).where(eq(schema.missions.id, id)).limit(1);
    if (!m || !ACTIVE.includes(m.state as (typeof ACTIVE)[number])) continue;
    await runMission(id, m.revision);
    await notifyPriceDrop(id, baselines.get(id) ?? (await priceDropBaseline(id)));
  }
  sum.missions = [...affected];
  logEvent("live.recheck", { ...sum, missionId: missionId ?? null });
  return sum;
}

/**
 * Search again for active missions not searched in the last 20 h (or just `missionId`), adding
 * newly verified stores. Missions with new stores are re-run.
 */
export async function rediscover(limit: number, deadlineMs: number, missionId?: string): Promise<RediscoverSummary> {
  const sum: RediscoverSummary = { searched: 0, newStores: 0, skippedForDeadline: 0 };
  const db = await getDb();
  const cutoff = new Date(Date.now() - REDISCOVER_AFTER_MS).toISOString();
  const missions = await db
    .select()
    .from(schema.missions)
    .where(
      and(
        inArray(schema.missions.state, [...ACTIVE]),
        missionId ? eq(schema.missions.id, missionId) : and(eq(schema.missions.tracking, true), or(isNull(schema.missions.liveSearchedAt), lt(schema.missions.liveSearchedAt, cutoff))),
      ),
    )
    .orderBy(sql`${schema.missions.liveSearchedAt} asc nulls first`)
    .limit(limit);
  for (const m of missions) {
    if (deadlineMs - Date.now() < DISCOVER_RESERVE_MS) {
      sum.skippedForDeadline += 1;
      continue;
    }
    // Recheck now: search again unless another run did so in the last 2 minutes.
    // One item's failed search (its page says so) doesn't stop the others.
    const r = await discover(m.id, { deadlineMs, minAgeMs: missionId ? undefined : REDISCOVER_AFTER_MS }).catch((e: Error) => {
      logEvent("live.rediscover_failed", { missionId: m.id, error: e.message.slice(0, 160) });
      return null;
    });
    if (!r?.claimed) continue;
    sum.searched++;
    sum.newStores += r.newStores;
    if (r.newStores > 0 && deadlineMs - Date.now() >= FETCH_RESERVE_MS) await runMission(m.id, m.revision);
    if (r.budgetExceeded) break;
  }
  logEvent("live.rediscover", { ...sum, missionId: missionId ?? null });
  return sum;
}

/** Cron entry point: rechecks tracked pages (price tracking only unless LIVE_DAILY_REDISCOVER=on). */
export async function runDaily(deadlineMs: number): Promise<DailySummary> {
  const r = await recheckDue(500, deadlineMs, undefined, { lookaheadMs: DAILY_LOOKAHEAD_MS });
  if (process.env.LIVE_DAILY_REDISCOVER === "on") {
    const d = await rediscover(20, deadlineMs);
    return { checked: r.checked, changed: r.changed, failed: r.failed, newStores: d.newStores, skippedForDeadline: r.skippedForDeadline + d.skippedForDeadline };
  }
  return { checked: r.checked, changed: r.changed, failed: r.failed, newStores: 0, skippedForDeadline: r.skippedForDeadline };
}

/**
 * "Recheck now" for one mission (the live demo path): every tracked page of the mission, then a
 * scoped rediscover, then the normal pipeline. Same code as the cron, scoped and on demand.
 */
export async function recheckNow(missionId: string, revision: number, budgetMs = 50_000): Promise<{ recheck: RecheckSummary; rediscover: RediscoverSummary }> {
  const deadline = Date.now() + budgetMs;
  const recheck = await recheckDue(100, deadline, missionId);
  const found = await rediscover(1, deadline, missionId);
  await runMission(missionId, revision);
  return { recheck, rediscover: found };
}
