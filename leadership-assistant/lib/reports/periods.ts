/**
 * The periods the Reports page offers (DECISIONS.md D65, D66): the school years of the chat's period
 * picker, 2022/23 to the current one, with their semesters and weeks. A period the copy has no
 * attendance marks for stays in the list, marked, so the reader sees why its report is empty.
 * Pure, and shared by the page and its tests.
 */
import { describeDays, periodLabel, schoolYears, weeksOf } from "@/lib/ai/period";
import { attendanceCopy, type Coverage } from "@/lib/data/coverage";
import { semesters } from "./spec";

/** A period offered in a list: a school year, a semester or a week. */
export interface Choice {
  label: string;
  from: string;
  to: string;
  /** Start year of the school year it belongs to: 2025 for 2025/26. */
  year: number;
  /** The copy has no attendance marks in it. */
  empty: boolean;
}

export interface ReportPeriods {
  /** Newest first, as are the other lists. */
  years: Choice[];
  semesters: Choice[];
  /** The weeks of every school year; the picker shows one year's at a time. */
  weeks: Choice[];
  /** The first day a report may start on. */
  earliest: string;
}

export function reportPeriods(today: string, c: Pick<Coverage, "lesson" | "session">): ReportPeriods {
  const all = schoolYears(today);
  const empty = (from: string, to: string) => !attendanceCopy(c, from, to < today ? to : today).has;
  return {
    years: all.map((y) => ({ label: y.current ? `This school year (${y.label})` : `School year ${y.label}`, from: y.period.from, to: y.period.to, year: y.year, empty: empty(y.period.from, y.period.to) })),
    semesters: all.flatMap((y) =>
      semesters(y.year)
        .reverse()
        .filter((s) => s.from <= today)
        .map((s) => ({ label: `${s.label} (${describeDays(s.from, s.to)})`, from: s.from, to: s.to, year: y.year, empty: empty(s.from, s.to) })),
    ),
    weeks: all.flatMap((y) =>
      weeksOf(y.year, today).map((w) => {
        const label = periodLabel(w, today);
        const days = describeDays(w.from, w.to);
        return { label: label.startsWith("Week of") ? days : `${label} (${days})`, from: w.from, to: w.to, year: y.year, empty: empty(w.from, w.to) };
      }),
    ),
    earliest: all.at(-1)!.period.from,
  };
}
