/**
 * Sync schedule (spec section 4). One Railway cron calls /api/cron/tick every 30 minutes; this file
 * decides which jobs are due. Times are Tbilisi time (UTC+4, no daylight saving).
 */
import { ALL_ENTITIES, entitiesInGroup, findEntity, type EntityDef } from "./entities";
import type { SyncMode } from "./sync";

export const SCHOOL_TZ_OFFSET_MIN = 4 * 60;

export interface JobDef {
  name: string;
  mode: SyncMode;
  entities: () => EntityDef[];
  /** Daily at this Tbilisi time, or every N minutes. */
  dailyAt?: { hour: number; minute: number };
  everyMinutes?: number;
  /** Only Monday-Friday 08:00-17:00 Tbilisi time. */
  schoolHoursOnly?: boolean;
  /** For incremental jobs: how far back to read. */
  windowDays?: number;
}

const pick = (...names: string[]) => () => names.map((n) => findEntity(n)!);

export const JOBS: JobDef[] = [
  // People first so new students and classes exist before their marks; then everything else.
  { name: "nightly-full", mode: "full", dailyAt: { hour: 3, minute: 0 }, entities: () => ALL_ENTITIES },
  { name: "attendance-recent", mode: "incremental", everyMinutes: 30, schoolHoursOnly: true, windowDays: 7, entities: pick("Attendances") },
  { name: "cover", mode: "incremental", everyMinutes: 60, schoolHoursOnly: true, windowDays: 7, entities: pick("StaffCovers", "StaffAbsences") },
  { name: "assessment", mode: "incremental", everyMinutes: 120, windowDays: 14, entities: () => entitiesInGroup("assessment") },
  { name: "behaviour", mode: "full", everyMinutes: 120, entities: () => entitiesInGroup("behaviour") },
];

/** Wall-clock parts in Tbilisi. */
export function tbilisiParts(d: Date) {
  const local = new Date(d.getTime() + SCHOOL_TZ_OFFSET_MIN * 60_000);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth(), day: local.getUTCDate(), weekday: local.getUTCDay(), hour: local.getUTCHours(), minute: local.getUTCMinutes() };
}

/** The instant of a Tbilisi wall-clock time on the same Tbilisi day as `d`. */
export function tbilisiInstant(d: Date, hour: number, minute: number): Date {
  const p = tbilisiParts(d);
  return new Date(Date.UTC(p.year, p.month, p.day, hour, minute) - SCHOOL_TZ_OFFSET_MIN * 60_000);
}

export function inSchoolHours(d: Date): boolean {
  const p = tbilisiParts(d);
  const mins = p.hour * 60 + p.minute;
  return p.weekday >= 1 && p.weekday <= 5 && mins >= 8 * 60 && mins < 17 * 60;
}

/** The nightly window: no interval jobs between 02:30 and 05:00 so they never overlap the full sync. */
function inNightlyWindow(d: Date): boolean {
  const p = tbilisiParts(d);
  const mins = p.hour * 60 + p.minute;
  return mins >= 2 * 60 + 30 && mins < 5 * 60;
}

/** Cron ticks are not exact; treat a job as due this much before its interval is up. */
const SLACK_MS = 3 * 60_000;

export function dueJobs(now: Date, lastStarted: Record<string, Date | undefined>, jobs: JobDef[] = JOBS): JobDef[] {
  const due = jobs.filter((job) => {
    const last = lastStarted[job.name];
    if (job.dailyAt) {
      const today = tbilisiInstant(now, job.dailyAt.hour, job.dailyAt.minute);
      return now >= today && (!last || last < today);
    }
    if (job.everyMinutes) {
      if (job.schoolHoursOnly && !inSchoolHours(now)) return false;
      if (inNightlyWindow(now)) return false;
      return !last || now.getTime() - last.getTime() >= job.everyMinutes * 60_000 - SLACK_MS;
    }
    return false;
  });
  // A due full sync already covers everything the interval jobs would read: run it alone.
  const daily = due.filter((j) => j.dailyAt);
  return daily.length ? daily : due;
}
