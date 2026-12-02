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
}
