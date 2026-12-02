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
  { entity: "StudentFlatView", group: g, table: s.bromcomStudentFlatView, singular: "Student", keyFields: ["studentID"], pageSize: 500 },
  { entity: "StudentCurrentClass", group: g, table: s.bromcomStudentCurrentClass, singular: "StudentCurrentClass", keyFields: [ROW_HASH] },
  { entity: "Staff", group: g, table: s.bromcomStaff, singular: "Staff", keyFields: ["staffID"] },
  { entity: "StaffFlatView", group: g, table: s.bromcomStaffFlatView, singular: "Staff", keyFields: ["employeeID"], pageSize: 500 },
  { entity: "YearGroups", group: g, table: s.bromcomYearGroups, singular: "YearGroup", keyFields: ["yearGroupID"] },
  { entity: "Classes", group: g, table: s.bromcomClasses, singular: "Class", keyFields: ["classID"] },
  { entity: "SubjectClasses", group: g, table: s.bromcomSubjectClasses, singular: "SubjectClass", keyFields: [ROW_HASH] },
  { entity: "Subjects", group: g, table: s.bromcomSubjects, singular: "Subject", keyFields: ["subjectID"] },
  { entity: "Departments", group: g, table: s.bromcomDepartments, singular: "Department", keyFields: ["departmentID"] },
  { entity: "DepartmentTeachers", group: g, table: s.bromcomDepartmentTeachers, singular: "DepartmentTeacher", keyFields: [ROW_HASH] },
  { entity: "CollectionExecutives", group: g, table: s.bromcomCollectionExecutives, singular: "CollectionExecutive", keyFields: [ROW_HASH] },
  { entity: "Users", group: g, table: s.bromcomUsers, singular: "User", keyFields: [ROW_HASH] },
  { entity: "UserRoles", group: g, table: s.bromcomUserRoles, singular: "UserRole", keyFields: [ROW_HASH] },
  // Not in the spec's list; needed to know which students and teachers belong to each class (D31).
  { entity: "YearGroupSubjectClasses", group: g, table: s.bromcomYearGroupSubjectClasses, singular: "YearGroupSubjectClass", keyFields: [ROW_HASH] },
  { entity: "YearGroupSubjectStudents", group: g, table: s.bromcomYearGroupSubjectStudents, singular: "YearGroupSubjectStudent", keyFields: [ROW_HASH] },
  { entity: "YearGroupSubjectTeachers", group: g, table: s.bromcomYearGroupSubjectTeachers, singular: "YearGroupSubjectTeacher", keyFields: [ROW_HASH] },
];
