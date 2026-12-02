/** Timetable and cover. Sync: nightly full; StaffCovers and StaffAbsences also hourly in school hours. */
import * as s from "@/db/schema";
import { ROW_HASH } from "../keys";
import { sinceDate } from "./filters";
import type { EntityDef } from "./types";

const g = "timetable" as const;

export const timetableEntities: EntityDef[] = [
  { entity: "TimeTable", group: g, table: s.bromcomTimeTable, singular: "TimeTable", keyFields: [ROW_HASH], incrementalFallback: "skip" },
  { entity: "StudentTimetables", group: g, table: s.bromcomStudentTimetables, singular: "StudentTimetable", keyFields: [ROW_HASH], incrementalFallback: "skip" },
  { entity: "PeriodStructures", group: g, table: s.bromcomPeriodStructures, singular: "PeriodStructure", keyFields: [ROW_HASH] },
  { entity: "Calendars", group: g, table: s.bromcomCalendars, singular: "Calendar", keyFields: ["calendarID"] },
  { entity: "StaffCovers", group: g, table: s.bromcomStaffCovers, singular: "StaffCover", keyFields: ["coverID"], incrementalFilter: sinceDate("coverDate") },
  // Absences can start long before the window and are few, so incremental runs re-read them all.
  { entity: "StaffAbsences", group: g, table: s.bromcomStaffAbsences, singular: "StaffAbsence", keyFields: ["staffAbsenceID"], incrementalFallback: "full" },
];
