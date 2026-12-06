/**
 * Sync schedule (spec section 4). One Railway cron calls /api/cron/tick every 30 minutes; this file
 * decides which jobs are due. Times are Tbilisi time (UTC+4, no daylight saving).
 */
import { FIRST_SCHOOL_YEAR, schoolYearLabel } from "@/lib/ai/period";
import { ALL_ENTITIES, entitiesInGroup, findEntity, type EntityDef } from "./entities";
import { schoolYearStart } from "./entities/filters";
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
  /** Runs once, when it has never run to completion: the history load of a past school year (D58). */
  once?: boolean;
  /** For history jobs: the exact dates to read. */
  window?: { from: string; to: string };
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

/** Dated entities worth loading for past school years: lesson and session attendance, and cover. */
export const HISTORY_ENTITIES = ["Attendances", "StaffCovers"];

export const historyJobName = (startYear: number) => `history-${startYear}-${String(startYear + 1).slice(2)}`;

/**
 * One job per past school year, 2022/23 (the first year the period picker offers) up to the year
 * before the current one. Each reads exactly that year and runs once; the nightly full sync keeps
 * reading the current year only, and leaves older rows as they are (DECISIONS.md D58).
 */
export function historyJobs(now: Date): JobDef[] {
  const current = schoolYearStart(now).getUTCFullYear();
  const jobs: JobDef[] = [];
  for (let y = FIRST_SCHOOL_YEAR; y < current; y++) {
    jobs.push({ name: historyJobName(y), mode: "full", once: true, window: { from: `${y}-09-01`, to: `${y + 1}-08-31` }, entities: pick(...HISTORY_ENTITIES) });
  }
  return jobs;
}

/** "2025/26" for a history job's name, or null for any other job. */
export function historyJobYear(name: string): string | null {
  const m = /^history-(\d{4})-\d{2}$/.exec(name);
  return m ? schoolYearLabel(Number(m[1])) : null;
}

/** The scheduled jobs plus the history loads that exist as of `now`. */
export function allJobs(now: Date): JobDef[] {
  return [...JOBS, ...historyJobs(now)];
}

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

export function dueJobs(now: Date, lastStarted: Record<string, Date | undefined>, jobs: JobDef[] = allJobs(now)): JobDef[] {
  const due = jobs.filter((job) => {
    const last = lastStarted[job.name];
    if (job.once) return false;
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
  if (daily.length) return daily;
  // Past school years load one per tick after the regular jobs, oldest first, never in the nightly window.
  const history = inNightlyWindow(now) ? [] : jobs.filter((j) => j.once && !lastStarted[j.name]).slice(0, 1);
  return [...due, ...history];
}
