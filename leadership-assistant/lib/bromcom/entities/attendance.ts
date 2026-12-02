/**
 * Attendance. Sync: nightly full for the year; every 30 minutes in school hours for the last 7 days
 * (by lesson date). Attendance is taken per lesson at BGA; AM/PM session marks are derived from it,
 * so all attendance answers use lesson-level marks. Reason codes can change after the day, which is
 * why the recent window is re-read every 30 minutes and the whole year nightly.
 */
import * as s from "@/db/schema";
import { ROW_HASH } from "../keys";
import { sinceDate } from "./filters";
import type { EntityDef } from "./types";

const g = "attendance" as const;

export const attendanceEntities: EntityDef[] = [
  { entity: "Attendances", group: g, table: s.bromcomAttendances, singular: "Attendance", keyFields: ["attendanceID"], incrementalFilter: sinceDate("calendarStartDate"), pageSize: 5000, fullWindow: { column: "calendarStartDate", from: "schoolYear", daysAhead: 1 } },
  { entity: "AttendanceSessions", group: g, table: s.bromcomAttendanceSessions, singular: "AttendanceSession", keyFields: [ROW_HASH], incrementalFallback: "skip" },
  { entity: "AttendanceMarkSubcodes", group: g, table: s.bromcomAttendanceMarkSubcodes, singular: "AttendanceMarkSubcode", keyFields: ["markSubCodeID"] },
  // Every week of every student since records began; pages got slower each time, so this school year only.
  { entity: "StudentAttendanceByWeek", group: g, table: s.bromcomStudentAttendanceByWeek, singular: "StudentAttendanceByWeek", keyFields: ["studentID", "startDate"], incrementalFallback: "skip", pageSize: 10000, fullWindow: { column: "startDate", from: "schoolYear", daysAhead: 7 } },
  // Not in the spec's list; says what each mark means (present / late / absent) (D31).
  { entity: "Marks", group: g, table: s.bromcomMarks, singular: "Mark", keyFields: [ROW_HASH] },
];
