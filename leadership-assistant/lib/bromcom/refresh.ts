/**
 * On-demand refresh (DECISIONS D55). The app answers from its copy of Bromcom, taken on the schedule
 * in schedule.ts, so an entry made in Bromcom a moment ago is not in the copy yet. Before a question
 * about recent days is answered, the area it needs is refreshed if its copy is older than
 * AUTO_MAX_AGE_MS; when the user says something is missing or asks to check again, it is refreshed
 * again after FORCED_MIN_AGE_MS. A refresh is the area's ordinary scheduled job run now: one job at a
 * time (the sync_jobs lock), never while another job runs, and a failed refresh leaves the copy as it
 * was. Reads only, like everything else in this folder.
 */
import { and, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { syncJobs } from "@/db/schema";
import { claimJobNow, runClaimedJob, summarize } from "./jobs";
import { JOBS } from "./schedule";
import type { SyncDeps } from "./sync";

export const REFRESH_AREAS = ["attendance", "behaviour", "cover", "assessment"] as const;
export type RefreshArea = (typeof REFRESH_AREAS)[number];

/** The scheduled job that refreshes each area; a full sync refreshes every area. */
const AREA_JOB: Record<RefreshArea, string> = { attendance: "attendance-recent", behaviour: "behaviour", cover: "cover", assessment: "assessment" };
const FULL_JOBS = ["nightly-full", "manual-full"];

/** A copy younger than this is used as it is before answering about recent days. */
export const AUTO_MAX_AGE_MS = 5 * 60_000;
/** "Check again" fetches anew unless the copy was taken this recently. */
export const FORCED_MIN_AGE_MS = 60_000;

export interface Freshness {
  area: RefreshArea;
  /** When the copy was taken from Bromcom (the start of that sync), or null if never. */
  asOf: Date | null;
  /** True when this call fetched from Bromcom. */
  refreshed: boolean;
  /** Why a refresh did not happen. */
  skipped?: "fresh" | "busy" | "failed";
}

/** Jobs that finished: a running or failed job has not refreshed the copy (partial: most of it has). */
const DONE = ["success", "partial"];

/** Start of the latest finished run of the area's job or of a full sync: the copy's age. */
export async function lastSynced(db: Db, area: RefreshArea): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | string | null>`max(${syncJobs.startedAt})` })
    .from(syncJobs)
    .where(and(inArray(syncJobs.job, [AREA_JOB[area], ...FULL_JOBS]), inArray(syncJobs.status, DONE)));
  return row?.at ? new Date(row.at) : null;
}

/** Start of the latest finished full sync: when people, classes and the timetable were taken. */
export async function lastFullSync(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | string | null>`max(${syncJobs.startedAt})` })
    .from(syncJobs)
    .where(and(inArray(syncJobs.job, FULL_JOBS), inArray(syncJobs.status, DONE)));
  return row?.at ? new Date(row.at) : null;
}

/** Refresh an area from Bromcom unless its copy is younger than maxAgeMs. */
export async function ensureFresh(deps: SyncDeps, area: RefreshArea, maxAgeMs: number, now = new Date()): Promise<Freshness> {
  const { db } = deps;
  const asOf = await lastSynced(db, area);
  if (asOf && now.getTime() - asOf.getTime() < maxAgeMs) return { area, asOf, refreshed: false, skipped: "fresh" };
  const job = JOBS.find((j) => j.name === AREA_JOB[area]);
  if (!job) throw new Error(`No job for area ${area}`);
  const { claimed, busy } = await claimJobNow(db, job, now);
  if (busy || !claimed.length) return { area, asOf, refreshed: false, skipped: "busy" };
  const outcome = await runClaimedJob(deps, claimed[0], now);
  console.info(`${summarize(outcome)} (refresh)`);
  if (outcome.status === "failed") return { area, asOf, refreshed: false, skipped: "failed" };
  return { area, asOf: now, refreshed: true };
}

/** The copy's age per area and for the full sync, for the assistant's context. */
export async function freshnessOverview(db: Db): Promise<{ areas: Record<RefreshArea, Date | null>; full: Date | null }> {
  const areas = {} as Record<RefreshArea, Date | null>;
  for (const a of REFRESH_AREAS) areas[a] = await lastSynced(db, a);
  return { areas, full: await lastFullSync(db) };
}
