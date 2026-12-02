import { createHash } from "node:crypto";
import type { BromcomRow } from "./client";

/**
 * Key for entities with no natural ID column (timetable rows, link tables): a hash of the whole
 * stored row. Identical rows collapse into one; a changed row becomes a new row and the old one is
 * removed by the next full sync.
 */
export const ROW_HASH = "#rowhash";

export function rowHash(row: BromcomRow): string {
  const sorted = Object.keys(row).sort().map((k) => [k, row[k]]);
  return createHash("sha1").update(JSON.stringify(sorted)).digest("hex");
}

/** Union of column names across rows, in first-seen order. */
export function columnsOf(rows: BromcomRow[]): string[] {
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
}

function isPresent(v: unknown): boolean {
  return v !== null && v !== undefined && v !== "";
}

export function keyOf(row: BromcomRow, fields: string[]): string {
  if (fields.length === 1 && fields[0] === ROW_HASH) return rowHash(row);
  const parts = fields.map((f) => {
    const v = row[f];
    if (!isPresent(v)) throw new Error(`Row has no value for key field ${f}`);
    return String(v);
  });
  return parts.join("|");
}

function uniqueOn(rows: BromcomRow[], fields: string[]): boolean {
  const seen = new Set<string>();
  for (const r of rows) {
    if (fields.some((f) => !isPresent(r[f]))) return false;
    const k = fields.map((f) => String(r[f])).join("|");
    if (seen.has(k)) return false;
    seen.add(k);
  }
  return true;
}

/**
 * Find the primary key from the real data instead of guessing column names:
 * 1) "Id"/"<Singular>Id" if present and unique, 2) any single "...Id" column that is unique,
 * 3) any pair of "...Id" columns unique together. Returns null if nothing qualifies.
 */
export function detectKeyFields(rows: BromcomRow[], singular: string): string[] | null {
  if (rows.length === 0) return null;
  const cols = columnsOf(rows);
  const lower = new Map(cols.map((c) => [c.toLowerCase(), c]));
  const preferred = ["id", `${singular}id`.toLowerCase()]
    .map((c) => lower.get(c))
    .filter((c): c is string => !!c);
  const idCols = cols.filter((c) => /id$/i.test(c));
  const singles = [...new Set([...preferred, ...idCols])];
  for (const c of singles) if (uniqueOn(rows, [c])) return [c];
  for (let i = 0; i < idCols.length; i++)
    for (let j = i + 1; j < idCols.length; j++) if (uniqueOn(rows, [idCols[i], idCols[j]])) return [idCols[i], idCols[j]];
  return null;
}

/** Validate configured key fields against real rows; returns an error message or null. */
export function validateKeyFields(rows: BromcomRow[], fields: string[]): string | null {
  if (rows.length === 0 || (fields.length === 1 && fields[0] === ROW_HASH)) return null;
  const cols = new Set(columnsOf(rows));
  const missing = fields.filter((f) => !cols.has(f));
  if (missing.length) return `Key field(s) ${missing.join(", ")} not in response. Real columns: ${[...cols].join(", ")}`;
  if (!uniqueOn(rows, fields)) return `Key field(s) ${fields.join(", ")} are not unique or have empty values`;
  return null;
}
