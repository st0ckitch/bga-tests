/**
 * Runs scheduled jobs. Only one job runs at a time across all ticks (two full syncs of the same table
 * at once could delete each other's rows), enforced by a running row in sync_jobs taken under a
 * transaction-level advisory lock.
 */
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { syncJobs, syncRuns } from "@/db/schema";
import { refreshUserAccess } from "@/lib/auth/users";
import { allJobs, dueJobs, type JobDef } from "./schedule";
import { ensureSchool } from "./school";
import { syncEntities, type SyncDeps, type SyncResult } from "./sync";
import { transform, type TransformResult } from "./transform";

const LOCK_KEY = 7_357_001;
/** A "running" row older than this is treated as a crashed run and ignored. */
const STALE_MS = 3 * 60 * 60_000;

export interface ClaimedJob {
  id: number;
  job: JobDef;
}

/** Atomically pick the due jobs and mark them running. Returns [] if another job is still running. */
export async function claimDueJobs(db: Db, now = new Date(), jobs: JobDef[] = allJobs(now)): Promise<{ claimed: ClaimedJob[]; busy?: string }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
    const [running] = await tx
      .select({ job: syncJobs.job })
      .from(syncJobs)
      .where(and(eq(syncJobs.status, "running"), gt(syncJobs.startedAt, new Date(now.getTime() - STALE_MS))))
      .limit(1);
    if (running) return { claimed: [], busy: running.job };

    // A failed or interrupted run does not count, so the job is tried again on the next tick.
    const lastRows = await tx
      .selectDistinctOn([syncJobs.job], { job: syncJobs.job, startedAt: syncJobs.startedAt })
      .from(syncJobs)
      .where(ne(syncJobs.status, "failed"))
      .orderBy(syncJobs.job, desc(syncJobs.startedAt));
    const last = Object.fromEntries(lastRows.map((r) => [r.job, r.startedAt]));
    const due = dueJobs(now, last, jobs);
    const claimed: ClaimedJob[] = [];
    for (const job of due) {
      const [row] = await tx.insert(syncJobs).values({ job: job.name, status: "running", startedAt: now }).returning({ id: syncJobs.id });
      claimed.push({ id: row.id, job });
    }
    return { claimed };
  });
}

export interface JobOutcome {
  job: string;
  status: "success" | "partial" | "failed";
  results: SyncResult[];
  transform: TransformResult[];
  usersDeactivated: number;
}

export async function runClaimedJob(deps: SyncDeps, claimed: ClaimedJob, now = new Date()): Promise<JobOutcome> {
  const { db } = deps;
  const { job } = claimed;
  try {
    // Never mix two schools' data (sandbox -> BGA is an env change).
    await ensureSchool(db, deps.clientFactory(() => {}).schoolId);
    const since = job.windowDays ? new Date(now.getTime() - job.windowDays * 86400_000) : undefined;
    // Sync group by group and rebuild the data model after each group, so people and classes are
    // usable within minutes even while the large timetable and attendance tables are still loading.
    const results: SyncResult[] = [];
    const built = new Map<string, TransformResult>();
    const groups = [...new Set(job.entities().map((e) => e.group))];
    for (const group of groups) {
      const groupResults = await syncEntities(deps, job.entities().filter((e) => e.group === group), { mode: job.mode, since, window: job.window });
      results.push(...groupResults);
      const synced = groupResults.filter((r) => r.status === "success").map((r) => r.entity);
      if (synced.length) for (const t of await transform(db, { sources: synced })) if (t.status !== "not_mapped" || !built.has(t.target)) built.set(t.target, t);
    }
    const transformed = [...built.values()];
    const staffOk = results.some((r) => r.entity === "Staff" && r.status === "success" && !r.warning && job.mode === "full");
    const usersDeactivated = staffOk ? await refreshUserAccess(db) : 0;
    const failed = results.filter((r) => r.status === "failed").length + transformed.filter((t) => t.status === "failed").length;
    const status = failed === 0 ? "success" : failed < results.length ? "partial" : "failed";
    const detail = {
      results: results.map((r) => ({ entity: r.entity, status: r.status, rows: r.rowsFetched, note: r.error ?? r.warning })),
      transform: transformed.filter((t) => t.status !== "not_mapped"),
      usersDeactivated,
    };
    await db.update(syncJobs).set({ status, finishedAt: new Date(), detail }).where(eq(syncJobs.id, claimed.id));
    return { job: job.name, status, results, transform: transformed, usersDeactivated };
  } catch (e) {
    await db.update(syncJobs).set({ status: "failed", finishedAt: new Date(), detail: { error: (e as Error).message } }).where(eq(syncJobs.id, claimed.id));
    return { job: job.name, status: "failed", results: [], transform: [], usersDeactivated: 0 };
  }
}

/** At startup: jobs and entity runs left "running" by a previous process are marked interrupted. */
export async function releaseInterruptedJobs(db: Db): Promise<number> {
  const jobs = await db
    .update(syncJobs)
    .set({ status: "failed", finishedAt: new Date(), detail: { error: "interrupted by a restart or deploy" } })
    .where(eq(syncJobs.status, "running"))
    .returning({ id: syncJobs.id });
  await db
    .update(syncRuns)
    .set({ status: "failed", finishedAt: new Date(), error: "interrupted by a restart or deploy" })
    .where(eq(syncRuns.status, "running"));
  return jobs.length;
}

/** Claim these jobs right now (admin buttons, on-demand refresh), unless another job is running. */
export async function claimJobsNow(db: Db, jobs: JobDef[], now = new Date()): Promise<{ claimed: ClaimedJob[]; busy?: string }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
    const [running] = await tx
      .select({ job: syncJobs.job })
      .from(syncJobs)
      .where(and(eq(syncJobs.status, "running"), gt(syncJobs.startedAt, new Date(now.getTime() - STALE_MS))))
      .limit(1);
    if (running) return { claimed: [], busy: running.job };
    const claimed: ClaimedJob[] = [];
    for (const job of jobs) {
      const [row] = await tx.insert(syncJobs).values({ job: job.name, status: "running", startedAt: now }).returning({ id: syncJobs.id });
      claimed.push({ id: row.id, job });
    }
    return { claimed };
  });
}

/** Claim one job right now (admin "Run full sync now"), unless another job is running. */
export function claimJobNow(db: Db, job: JobDef, now = new Date()): Promise<{ claimed: ClaimedJob[]; busy?: string }> {
  return claimJobsNow(db, [job], now);
}

/** One line per job for the server log (Railway logs), without any row data. */
export function summarize(o: JobOutcome): string {
  const ent = o.results.map((r) => `${r.entity}=${r.status === "success" ? r.rowsFetched : r.status}${r.error ? `(${r.error.slice(0, 120)})` : ""}`).join(" ");
  const tr = o.transform.filter((t) => t.status !== "not_mapped").map((t) => `${t.target}=${t.status === "built" ? t.rows : `failed(${t.error?.slice(0, 160)})`}`).join(" ");
  return `[sync-job] ${o.job} ${o.status} | ${ent} | model: ${tr || "-"} | usersDeactivated=${o.usersDeactivated}`;
}

/**
 * Claim the due jobs for a tick. A school switch (sandbox -> BGA is an env change) first clears the
 * previous school's data and history, so the full sync is due at the very next tick instead of
 * waiting for tomorrow's nightly run.
 */
export async function claimTick(deps: SyncDeps, now = new Date(), jobs: JobDef[] = allJobs(now)) {
  await ensureSchool(deps.db, deps.clientFactory(() => {}).schoolId);
  return claimDueJobs(deps.db, now, jobs);
}

/** Claim and run every due job, one after another. */
export async function runTick(deps: SyncDeps, now = new Date(), jobs: JobDef[] = allJobs(now)) {
  const { claimed, busy } = await claimTick(deps, now, jobs);
  const outcomes: JobOutcome[] = [];
  for (const c of claimed) outcomes.push(await runClaimedJob(deps, c, now));
  return { busy, outcomes };
}
