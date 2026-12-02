import type { RawTable } from "@/db/schema";

export type SyncGroup = "people" | "timetable" | "attendance" | "assessment" | "behaviour" | "custom";

export interface EntityDef {
  /** Bromcom endpoint name, e.g. "Students". */
  entity: string;
  group: SyncGroup;
  table: RawTable;
  /**
   * Primary key column(s) in the Bromcom response. Leave undefined until confirmed on the sandbox:
   * the sync then auto-detects a unique key (see lib/bromcom/keys.ts) and records it in sync_runs,
   * so it can be pinned here. Never fill this from a guess.
   */
  keyFields?: string[];
  /** Singular noun used for key auto-detection ("Students" -> "Student" -> StudentId). */
  singular: string;
  /**
   * entityFilter for an incremental run ("last 7 days", "changed since"). Needs a real date column,
   * so it stays undefined until the column is confirmed on the sandbox (DECISIONS.md D24).
   */
  incrementalFilter?: (since: Date) => string;
  /**
   * What an incremental run does while incrementalFilter is undefined: "full" re-reads everything
   * (fine for small tables), "skip" does nothing (tables too large to re-read every 30 minutes).
   */
  incrementalFallback?: "full" | "skip";
  /** Smaller pages for slow, wide or very large endpoints, so each request stays well inside the 30 s timeout. */
  pageSize?: number;
  /**
   * For very large date-based tables: a full sync reads only this date window, and removes rows
   * Bromcom no longer returns only inside it (older history is kept).
   */
  fullWindow?: { column: string; from: "schoolYear" | { daysBack: number }; daysAhead: number };
}
