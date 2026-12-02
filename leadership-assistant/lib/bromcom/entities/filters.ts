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
