/**
 * Which dates the copy holds, per data area (DECISIONS.md D58). Told to the model with every
 * question and shown in the period picker and on the Sync status page, so a period with no data gets
 * "the copy has no data for these dates" rather than zeros. Dates only, so no scope is needed.
 */
import { sql } from "drizzle-orm";
import type { Db } from "@/db";

export interface Span {
  from: string;
  to: string;
}

export const COVERAGE_AREAS = ["lesson", "session", "behaviour", "timetable", "cover", "results"] as const;
export type CoverageArea = (typeof COVERAGE_AREAS)[number];
export type Coverage = Record<CoverageArea, Span | null>;

const SOURCES: Record<CoverageArea, { table: string; column: string }> = {
  lesson: { table: "school.attendance_marks", column: "lesson_date" },
  session: { table: "school.session_marks", column: "session_date" },
  behaviour: { table: "school.behaviour_events", column: "event_date" },
  timetable: { table: "school.lessons", column: "lesson_date" },
  cover: { table: "school.cover_lessons", column: "lesson_date" },
  results: { table: "school.results", column: "entered_at" },
};

export const COVERAGE_LABELS: Record<CoverageArea, string> = {
  lesson: "lesson attendance",
  session: "AM/PM session attendance",
  behaviour: "behaviour",
  timetable: "timetable",
  cover: "cover",
  results: "marks",
};

const TTL_MS = 60_000;
const cache = new WeakMap<object, { at: number; value: Promise<Coverage> }>();

/** First and last date per area, cached for a minute per database. */
export function dataCoverage(db: Db, now = Date.now()): Promise<Coverage> {
  const hit = cache.get(db);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  const value = (async () => {
    const out = {} as Coverage;
    for (const area of COVERAGE_AREAS) {
      const s = SOURCES[area];
      const [row] = (await db.execute(sql.raw(`select left(min(${s.column})::text, 10) as "from", left(max(${s.column})::text, 10) as "to" from ${s.table}`))) as unknown as { from: string | null; to: string | null }[];
      out[area] = row?.from && row.to ? { from: row.from, to: row.to } : null;
    }
    return out;
  })();
  cache.set(db, { at: now, value });
  value.catch(() => cache.delete(db));
  return value;
}

/** One line for the system prompt. */
export function coverageLine(c: Coverage): string {
  const parts = COVERAGE_AREAS.map((a) => `${COVERAGE_LABELS[a]} ${c[a] ? `${c[a]!.from} to ${c[a]!.to}` : "none"}`);
  return `Data in the copy: ${parts.join("; ")}. Outside these dates the copy has no data: say so plainly instead of reporting zeros, and do not refresh_data for it (a refresh covers recent days only).`;
}

/** True when the period overlaps the dates an area covers. */
export function covers(span: Span | null, from: string, to: string): boolean {
  return !!span && span.from <= to && span.to >= from;
}

/** Which dates the copy has attendance marks for, lesson registers and AM/PM registration together. */
export interface AttendanceCopy {
  /** The copy holds attendance marks of either kind somewhere in the period. */
  has: boolean;
  /** First and last day the copy holds any; null when it holds none at all. */
  from: string | null;
  to: string | null;
}

export function attendanceCopy(c: Pick<Coverage, "lesson" | "session">, from: string, to: string): AttendanceCopy {
  const spans = [c.lesson, c.session].filter((s): s is Span => !!s);
  return {
    has: spans.some((s) => covers(s, from, to)),
    from: spans.map((s) => s.from).sort()[0] ?? null,
    to: spans.map((s) => s.to).sort().at(-1) ?? null,
  };
}
