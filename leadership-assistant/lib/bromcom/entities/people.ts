/**
 * People and structure. Sync: nightly, full. Keys from Bromcom's published API description
 * (docs/bromcom-v2-columns.md); every sync checks them against the real rows.
 */
import * as s from "@/db/schema";
import { ROW_HASH } from "../keys";
import type { EntityDef } from "./types";

const g = "people" as const;

export const peopleEntities: EntityDef[] = [
  { entity: "Students", group: g, table: s.bromcomStudents, singular: "Student", keyFields: ["studentID"] },
  // About 250 columns: the sandbox took ~30 s for one 4,000-row page, so read it in pages of 500.
  // Not one row per student in practice (the sandbox repeats studentID), so rows are keyed by hash.
  { entity: "StudentFlatView", group: g, table: s.bromcomStudentFlatView, singular: "Student", keyFields: [ROW_HASH], pageSize: 500 },
  { entity: "StudentCurrentClass", group: g, table: s.bromcomStudentCurrentClass, singular: "StudentCurrentClass", keyFields: [ROW_HASH] },
  { entity: "Staff", group: g, table: s.bromcomStaff, singular: "Staff", keyFields: ["staffID"] },
  // Several rows per employee in practice (one per contract role).
  { entity: "StaffFlatView", group: g, table: s.bromcomStaffFlatView, singular: "Staff", keyFields: [ROW_HASH], pageSize: 500 },
  { entity: "YearGroups", group: g, table: s.bromcomYearGroups, singular: "YearGroup", keyFields: ["yearGroupID"] },
  // classID repeats across rows in the sandbox; the data model uses YearGroupSubjectClasses instead.
  { entity: "Classes", group: g, table: s.bromcomClasses, singular: "Class", keyFields: [ROW_HASH] },
  { entity: "SubjectClasses", group: g, table: s.bromcomSubjectClasses, singular: "SubjectClass", keyFields: [ROW_HASH] },
  { entity: "Subjects", group: g, table: s.bromcomSubjects, singular: "Subject", keyFields: ["subjectID"] },
  // One row per department and subject.
  { entity: "Departments", group: g, table: s.bromcomDepartments, singular: "Department", keyFields: [ROW_HASH] },
  { entity: "DepartmentTeachers", group: g, table: s.bromcomDepartmentTeachers, singular: "DepartmentTeacher", keyFields: [ROW_HASH] },
  { entity: "CollectionExecutives", group: g, table: s.bromcomCollectionExecutives, singular: "CollectionExecutive", keyFields: [ROW_HASH] },
  { entity: "Users", group: g, table: s.bromcomUsers, singular: "User", keyFields: [ROW_HASH] },
  { entity: "UserRoles", group: g, table: s.bromcomUserRoles, singular: "UserRole", keyFields: [ROW_HASH] },
  // Not in the spec's list; needed to know which students and teachers belong to each class (D31).
  { entity: "YearGroupSubjectClasses", group: g, table: s.bromcomYearGroupSubjectClasses, singular: "YearGroupSubjectClass", keyFields: [ROW_HASH] },
  { entity: "YearGroupSubjectStudents", group: g, table: s.bromcomYearGroupSubjectStudents, singular: "YearGroupSubjectStudent", keyFields: [ROW_HASH] },
  { entity: "YearGroupSubjectTeachers", group: g, table: s.bromcomYearGroupSubjectTeachers, singular: "YearGroupSubjectTeacher", keyFields: [ROW_HASH] },
  // The SEN register, by the school's decision (D62): provision and need types, never the need notes (privacy.ts).
  // SENStudentNeeds returns a row for every student, most without a need type; the transform keeps those with one.
  { entity: "SENStudents", group: g, table: s.bromcomSenStudents, singular: "SENStudent", keyFields: [ROW_HASH] },
  { entity: "SENStudentNeeds", group: g, table: s.bromcomSenStudentNeeds, singular: "SENStudentNeed", keyFields: [ROW_HASH] },
];
