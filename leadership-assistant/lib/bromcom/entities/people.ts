/** People and structure. Sync: nightly, full. */
import * as s from "@/db/schema";
import type { EntityDef } from "./types";

const g = "people" as const;

export const peopleEntities: EntityDef[] = [
  { entity: "Students", group: g, table: s.bromcomStudents, singular: "Student" },
  { entity: "StudentFlatView", group: g, table: s.bromcomStudentFlatView, singular: "Student" },
  { entity: "StudentCurrentClass", group: g, table: s.bromcomStudentCurrentClass, singular: "StudentCurrentClass" },
  { entity: "Staff", group: g, table: s.bromcomStaff, singular: "Staff" },
  { entity: "StaffFlatView", group: g, table: s.bromcomStaffFlatView, singular: "Staff" },
  { entity: "YearGroups", group: g, table: s.bromcomYearGroups, singular: "YearGroup" },
  { entity: "Classes", group: g, table: s.bromcomClasses, singular: "Class" },
  { entity: "SubjectClasses", group: g, table: s.bromcomSubjectClasses, singular: "SubjectClass" },
  { entity: "Subjects", group: g, table: s.bromcomSubjects, singular: "Subject" },
  { entity: "Departments", group: g, table: s.bromcomDepartments, singular: "Department" },
  { entity: "DepartmentTeachers", group: g, table: s.bromcomDepartmentTeachers, singular: "DepartmentTeacher" },
  { entity: "CollectionExecutives", group: g, table: s.bromcomCollectionExecutives, singular: "CollectionExecutive" },
  { entity: "Users", group: g, table: s.bromcomUsers, singular: "User" },
  { entity: "UserRoles", group: g, table: s.bromcomUserRoles, singular: "UserRole" },
];
