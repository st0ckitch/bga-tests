/**
 * The period a chat is about (DECISIONS.md D58). Picked per chat: one school week (Monday to
 * Sunday), a date range, or a whole school year, from 2022/23 on. It is stored on the chat and on
 * each turn, and given to the model with every question as the default date range. Shared by the
 * server and the picker in the browser, so nothing here touches the database.
 */
import { z } from "zod";

/** The earliest school year the picker offers (2022/23). */
export const FIRST_SCHOOL_YEAR = 2022;

export type PeriodKind = "week" | "range" | "year";

export interface Period {
  kind: PeriodKind;
  /** Inclusive ISO dates. A week runs Monday to Sunday; a school year 1 September to 31 August. */
  from: string;
  to: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The shape a period has on the wire; checkPeriod does the rest. */
export const PeriodShape = z.object({ kind: z.enum(["week", "range", "year"]), from: z.string().regex(ISO), to: z.string().regex(ISO) });

export function isDay(s: string): boolean {
  return ISO.test(s) && !Number.isNaN(utc(s).getTime()) && iso(utc(s)) === s;
}

export function addDays(day: string, n: number): string {
  const d = utc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

/** Start year of the school year holding `day`: 2026-12-06 and 2027-05-01 are both 2026 (2026/27). */
export function schoolYearOf(day: string): number {
  const y = Number(day.slice(0, 4));
  return Number(day.slice(5, 7)) >= 9 ? y : y - 1;
}

/** "2026/27" */
export const schoolYearLabel = (startYear: number): string => `${startYear}/${String(startYear + 1).slice(2)}`;

export function schoolYearPeriod(startYear: number): Period {
  return { kind: "year", from: `${startYear}-09-01`, to: `${startYear + 1}-08-31` };
}

/** The school years the picker offers, newest first: the current one back to 2022/23. */
export function schoolYears(today: string): { year: number; label: string; period: Period; current: boolean }[] {
  const current = schoolYearOf(today);
  const out: { year: number; label: string; period: Period; current: boolean }[] = [];
  for (let y = current; y >= FIRST_SCHOOL_YEAR; y--) out.push({ year: y, label: schoolYearLabel(y), period: schoolYearPeriod(y), current: y === current });
  return out;
}

/** Monday to Sunday of the week holding `day`. */
export function weekOf(day: string): Period {
  const dow = (utc(day).getUTCDay() + 6) % 7;
  const from = addDays(day, -dow);
  return { kind: "week", from, to: addDays(from, 6) };
}

/** The weeks of a school year, from the week of 1 September to the week holding `today`, newest first. */
export function weeksOf(startYear: number, today: string): Period[] {
  const first = weekOf(`${startYear}-09-01`);
  const end = `${startYear + 1}-08-31`;
  const out: Period[] = [];
  for (let w = weekOf(today < end ? today : end); w.from >= first.from; w = { kind: "week", from: addDays(w.from, -7), to: addDays(w.to, -7) }) out.push(w);
  return out;
}

/** A new chat starts with the current school year. */
export function defaultPeriod(today: string): Period {
  return schoolYearPeriod(schoolYearOf(today));
}

export function samePeriod(a: Period | null | undefined, b: Period | null | undefined): boolean {
  return !!a && !!b && a.kind === b.kind && a.from === b.from && a.to === b.to;
}

/** Why a period sent by the browser is not acceptable, or null when it is. */
export function checkPeriod(p: Period, today: string): string | null {
  if (!isDay(p.from) || !isDay(p.to)) return "Dates must be yyyy-mm-dd";
  if (p.from > p.to) return "The period starts after it ends";
  if (p.from < `${FIRST_SCHOOL_YEAR}-09-01`) return `Periods start on 1 September ${FIRST_SCHOOL_YEAR} at the earliest`;
  if (p.to > `${schoolYearOf(today) + 1}-08-31`) return "The period ends after the current school year";
  if (p.kind === "week" && (utc(p.from).getUTCDay() !== 1 || addDays(p.from, 6) !== p.to)) return "A week runs Monday to Sunday";
  if (p.kind === "year" && (p.from !== `${p.from.slice(0, 4)}-09-01` || p.to !== `${Number(p.from.slice(0, 4)) + 1}-08-31`)) return "A school year runs 1 September to 31 August";
  return null;
}

const fmt = (day: string, opts: Intl.DateTimeFormatOptions) => utc(day).toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
const SHORT: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const FULL: Intl.DateTimeFormatOptions = { ...SHORT, year: "numeric" };

/** "1 Dec to 7 Dec 2026", "1 Dec 2026 to 15 Jan 2027", "6 Dec 2026". */
export function describeDays(from: string, to: string): string {
  if (from === to) return fmt(to, FULL);
  return `${fmt(from, from.slice(0, 4) === to.slice(0, 4) ? SHORT : FULL)} to ${fmt(to, FULL)}`;
}

/** Short name for the picker button: "This school year", "School year 2024/25", "This week", "Week of 30 Nov", a date range. */
export function periodLabel(p: Period, today: string): string {
  if (p.kind === "year") {
    const y = Number(p.from.slice(0, 4));
    return y === schoolYearOf(today) ? "This school year" : `School year ${schoolYearLabel(y)}`;
  }
  if (p.kind === "week") {
    const w = weekOf(today);
    if (p.from === w.from) return "This week";
    if (p.from === addDays(w.from, -7)) return "Last week";
    return `Week of ${fmt(p.from, p.from.slice(0, 4) === today.slice(0, 4) ? SHORT : FULL)}`;
  }
  return describeDays(p.from, p.to);
}

/** With dates: "this school year (2026/27), 1 Sep 2026 to 31 Aug 2027"; "the week of 30 Nov to 6 Dec 2026". */
export function describePeriod(p: Period, today: string): string {
  const days = describeDays(p.from, p.to);
  if (p.kind === "year") {
    const y = Number(p.from.slice(0, 4));
    return `${y === schoolYearOf(today) ? "this school year" : "school year"} ${schoolYearLabel(y)}, ${days}`;
  }
  if (p.kind === "week") return `the week of ${days}`;
  return days;
}

/** The system-prompt line for the selected period. */
export function periodContext(p: Period, today: string): string {
  const current = p.kind === "year" && Number(p.from.slice(0, 4)) === schoolYearOf(today);
  return `Selected period: ${describePeriod(p, today)} (${p.from} to ${p.to}${current ? ", so far to today" : ""}). Use these dates for every lookup unless the question names its own dates or period: then the question wins. A month, term or week named without a year means the one inside the selected period.`;
}
