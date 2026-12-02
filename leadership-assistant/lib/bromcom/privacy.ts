/**
 * What is never stored (spec sections 4 and 8): finance and payroll, bank details, background
 * checks, safeguarding, medical, SEN, contacts' phones and addresses, photos, plus other
 * special-category data (ethnicity, religion, nationality, disability, care status, free meals).
 *
 * Two layers, applied to every row before it is written:
 * 1) For entities that carry personal details, an allow-list: only these columns are kept, so a
 *    column Bromcom adds later is dropped by default.
 * 2) For every entity, a deny pattern on column names as a safety net.
 * Column names come from Bromcom's published API description (docs/bromcom-v2-columns.md).
 */
import type { BromcomRow } from "./client";

export const ALLOWED_COLUMNS: Record<string, string[]> = {
  Students: [
    "studentID", "admissionNumber", "startDate", "endDate", "firstName", "middleName", "lastName", "legalFullName",
    "preferredFullName", "preferredFirstName", "preferredLastName", "gender", "yearGroup", "tutorGroup", "yearGroupID",
    "tutorGroupID", "inYear", "chronologicalYeargroup", "numberOfPositiveEvents", "numberOfNegativeEvents",
  ],
  StudentFlatView: [
    "studentID", "firstName", "middleName", "lastName", "legalFullName", "preferredFirstName", "preferredLastName",
    "preferredFullName", "genderDescription", "admissionNumber", "dateOfEntry", "dateOfLeaving", "enrolmentStartDate",
    "enrolmentEndDate", "enrolmentStateName", "enrolmentStateDescription", "isLeaver", "yearGroup", "yearName",
    "headOfYear", "houseName", "headOfHouse", "mainTutor", "mainTutorStaffCode", "tutorNames", "tutorGroupName", "status",
    "hisHer", "hisHerCapitalised", "heshe", "heSheCapitalised", "himHer",
    // Bromcom's own attendance aggregates, kept to cross-check our lesson-level figures.
    "presentPercentageWithEA", "attendancePercentageClassnoEA", "attendancePercentageClassWithEA",
    "allAbsencesAttendancePercentageClass", "presentAttendanceCountClass", "lateAttendanceCountClass",
    "possiblesAttendanceCountClass", "allAbsencesAttendanceCountClass", "authorisedAttendanceCountClass",
    "unauthorisedAttendanceCountClass",
  ],
  Staff: [
    "staffID", "startDate", "endDate", "staffCode", "firstName", "middleName", "lastName", "legalFullName",
    "preferredFullName", "preferredFirstName", "preferredLastName", "title", "jobTitle", "workEmail", "isSupplyStaff",
  ],
  StaffFlatView: [
    "staffCode", "staffType", "employeeID", "jobTitle", "dateStarted", "dateLeft", "legalfullname", "preferredFullName",
    "firstName", "middleName", "lastName", "preferredFirstName", "preferredLastName", "workEmail", "userRoleList",
    "loginName", "teacherStatusDescription", "isSupplyStaff",
  ],
  StaffAbsences: [
    "staffAbsenceID", "employeeID", "staffAbsenceCodeDescription", "staffAbsenceTypeDescription", "duration",
    "isPersonal", "startDate", "endDate", "localCode", "startTime", "endTime", "status", "hoursLost", "isAnnualLeave",
  ],
};

/** Safety net for every entity. Matches column names, case-insensitive. */
export const SENSITIVE_COLUMN =
  /bank|sortcode|nationalinsurance|payroll|salary|basepay|payrate|paydecision|medical|illness|sen(need|primary|status)|provision|disabilit|doctor|surgery|nhs|bloodgroup|photo|image|contact\d|contactlist|siblinglist|parentaladdressee|parentalsalutation|emergencycontact|address|postcode|street|town|locality|buildingname|flatname|administrativearea|telephone|phone|sms|homeemail|alltimeemail|otheremail|studentemail|ethnic|religio|nationality|birthcountry|refugee|gypsy|pregnan|incare|careplan|caretype|caringauthority|adoptedfromcare|fsm|freemeal|premium|deprivation|dateofbirth|birthday|ageyears|monthofbirth|internalcomment|privatenotes|safeguard|exclusion|excludedsessions|excludeddays|genderidentity|pronoun|vehicle/i;

/**
 * UserDefinedFieldsData can hold anything a school configured, medical or SEN notes included.
 * Values are kept only for field names on UDF_ALLOWED_FIELDS (comma-separated, case-insensitive).
 */
export function udfAllowed(row: BromcomRow, env: Record<string, string | undefined> = process.env): boolean {
  const allowed = (env.UDF_ALLOWED_FIELDS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const name = String(row.userDefinedFieldTypeName ?? "").trim().toLowerCase();
  return !!name && allowed.includes(name) && !SENSITIVE_COLUMN.test(name);
}

export function filterColumns(entity: string, row: BromcomRow): BromcomRow {
  const allow = ALLOWED_COLUMNS[entity];
  const out: BromcomRow = {};
  for (const [k, v] of Object.entries(row)) {
    if (allow && !allow.includes(k)) continue;
    if (SENSITIVE_COLUMN.test(k)) continue;
    out[k] = v;
  }
  return out;
}

/** Rows of an entity that may be stored at all. */
export function rowAllowed(entity: string, row: BromcomRow, env?: Record<string, string | undefined>): boolean {
  if (entity === "UserDefinedFieldsData") return udfAllowed(row, env);
  return true;
}
