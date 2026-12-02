/**
 * entityFilter helpers. Syntax from the Partner Portal guide: SQL-like on the endpoint's column
 * names, e.g. CONVERT(DATE,Column1) = '2026-11-30'. Column names come from the API description.
 */
export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function sinceDate(column: string) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(column)) throw new Error(`Invalid column ${column}`);
  return (since: Date) => `CONVERT(DATE,${column}) >= '${isoDate(since)}'`;
}

/** 1 September of the current school year (Tbilisi dates; months before September belong to the previous year). */
export function schoolYearStart(now: Date): Date {
  const y = now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, 8, 1));
}

export function windowFor(w: { from: "schoolYear" | { daysBack: number }; daysAhead: number }, now: Date): { from: string; to: string } {
  const from = w.from === "schoolYear" ? schoolYearStart(now) : new Date(now.getTime() - w.from.daysBack * 86400_000);
  const to = new Date(now.getTime() + w.daysAhead * 86400_000);
  return { from: isoDate(from), to: isoDate(to) };
}

export function windowFilter(column: string, win: { from: string; to: string }): string {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(column)) throw new Error(`Invalid column ${column}`);
  return `CONVERT(DATE,${column}) >= '${win.from}' AND CONVERT(DATE,${column}) <= '${win.to}'`;
}
