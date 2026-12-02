/**
 * Data layer contracts. Every function takes a Scope and applies it in SQL on the server, whatever
 * the caller asked for (spec section 5/6). Every result carries meta for the "How I got this" line.
 */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";

/** What the current user may see. `all` = SLT/Principal/Admin. Built from roles in phase 3. */
export type Scope =
  | { all: true }
  | {
      all?: false;
      /** Teaching groups the user teaches, or (HoD/section) all classes of their subjects/section. */
      classIds: string[];
      /** Students with full visibility (tutor group, section). */
      studentIds: string[];
      /** Staff whose absence/cover/timetable the user may see (themselves; HoD: their department). */
      staffIds: string[];
    };

export const FULL_SCOPE: Scope = { all: true };

export interface DateRange {
  /** Inclusive ISO dates, yyyy-mm-dd. */
  from: string;
  to: string;
}

export interface DataMeta {
  /** Data-model tables read. */
  source: string[];
  filters: Record<string, string | number | boolean | undefined>;
  dateRange?: DateRange;
  rowCount: number;
  note?: string;
}

export interface DataResult<T> {
  rows: T[];
  meta: DataMeta;
}

/** Thrown when the user asks for something outside their scope. The tool says "no access" and reveals nothing. */
export class NoAccessError extends Error {
  constructor(what = "this data") {
    super(`No access to ${what}`);
  }
}

export class BadInputError extends Error {}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function checkRange(r: DateRange): DateRange {
  if (!ISO_DATE.test(r.from) || !ISO_DATE.test(r.to) || Number.isNaN(Date.parse(r.from)) || Number.isNaN(Date.parse(r.to))) {
    throw new BadInputError("Dates must be yyyy-mm-dd");
  }
  if (r.from > r.to) throw new BadInputError("Date range starts after it ends");
  return r;
}

export function result<T>(rows: T[], meta: Omit<DataMeta, "rowCount">): DataResult<T> {
  const filters = Object.fromEntries(Object.entries(meta.filters).filter(([, v]) => v !== undefined));
  return { rows, meta: { ...meta, filters, rowCount: rows.length } };
}

export async function query<T>(db: Db, q: SQL): Promise<T[]> {
  return (await db.execute(q)) as unknown as T[];
}

/** A text[] parameter. Sent as one JSON value, so empty lists and any characters are safe. */
export function arr(ids: string[]): SQL {
  return sql`array(select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`;
}
