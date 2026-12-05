/** Date ranges for the Overview page, from an ISO date (the Tbilisi "today"). */
import type { DateRange } from "@/lib/data";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (day: string) => new Date(`${day}T00:00:00Z`);

export function addDays(day: string, n: number): string {
  const d = utc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

/** Monday of the week that holds `today`, to today. */
export function thisWeek(today: string): DateRange {
  const dow = (utc(today).getUTCDay() + 6) % 7;
  return { from: addDays(today, -dow), to: today };
}

/** The previous Monday to Sunday. */
export function previousWeek(today: string): DateRange {
  const w = thisWeek(today);
  return { from: addDays(w.from, -7), to: addDays(w.from, -1) };
}

export function thisMonth(today: string): DateRange {
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

/** The last `n` days including today. */
export function lastDays(today: string, n: number): DateRange {
  return { from: addDays(today, -(n - 1)), to: today };
}

/** 1 September of the current school year, to today. */
export function schoolYear(today: string): DateRange {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return { from: `${m >= 9 ? y : y - 1}-09-01`, to: today };
}

/** "1 Dec to 5 Dec 2026" for a caption. */
export function describeRange(r: DateRange): string {
  const f = (day: string, withYear: boolean) =>
    utc(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
  return r.from === r.to ? f(r.to, true) : `${f(r.from, false)} to ${f(r.to, true)}`;
}
