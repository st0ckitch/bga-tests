import { describe, expect, it } from "vitest";
import { ALLOWED_COLUMNS, filterColumns, rowAllowed, SENSITIVE_COLUMN } from "@/lib/bromcom/privacy";

// Every sensitive column documented in Bromcom's API description for the synced endpoints.
const SENSITIVE = [
  "dateOfBirth", "bloodGroup", "nhsNumber", "ethnicityID", "ethnicity", "nationality", "photoFileName", "isPregnantStudent",
  "pupilPremiumFlag", "everFSM6Flag", "hasDisabilityLivingAllowance", "adoptedFromCareTypeName", "photoData", "studentContactList",
  "medicalConditionsList", "medicalConditionsNotesList", "doctorFirstName", "surgeryName", "inCareFlag", "carePlan", "careTypeName",
  "caringAuthority", "isEligibleForFreeMeal", "fsmStartDate", "senNeedList", "senPrimaryNeedCode", "provisionName", "birthCountryName",
  "ethnicityCode", "nationalityName", "refugeeAsylumSeekerTypeName", "gypsyCodeName", "contact1Telephone", "contact1Email",
  "contact2Details", "studentMainAddress", "studentMainPostCode", "studentMainTown", "studentMainStreet", "studentEmail",
  "studentTelephone", "privateNotes", "religiousAffiliationDescription", "isDeprivationPupilPremium", "numberOfExcludedSessions",
  "totalNumberOfExcludedDays", "preferredPronounName", "genderIdentityName", "nationalInsuranceNumber", "payrollNumber",
  "bankAccountNumber", "bankAccountSortCode", "declaredDisability", "street", "town", "postCode", "buildingNameNumber",
  "priorityPhoneNumber", "prioritySMSNumber", "homeEmail", "allTimeEmail", "otherEmail", "emergencyContact1", "annualSalary",
  "workforceCensusAnnualBasePay", "illnessCategoryDescription", "illnessCategoryName", "staffAbsencePayDecisionTypeDescription",
  "authorisedPayRate", "payrollAbsenceCategory", "internalComment", "vehicles", "medicalConditionTypesList", "daysToBirthday",
];

// Columns the app needs; the safety net must not remove them.
const NEEDED = [
  "studentID", "preferredFullName", "legalFullName", "yearGroupID", "tutorGroupID", "workEmail", "staffID", "staffCode", "employeeID",
  "mark", "markMeaningName", "physicallyPresent", "absentKeyMark", "calendarStartDate", "collectionID", "classID", "subjectID",
  "result", "gradeValue", "gradeSetID", "columnHeading", "resultsetName", "lockedDate", "eventDate", "comment", "adjustment",
  "excludeFromReportTotals", "coverDate", "coveredEmployeeID", "coveringEmployeeID", "staffAbsenceTypeDescription", "attendanceComment",
  "teacherID", "periodStartDate", "locationName", "hisHer", "heshe", "lateAttendanceCountClass",
];

describe("privacy filter", () => {
  it.each(SENSITIVE)("drops %s", (col) => {
    expect(SENSITIVE_COLUMN.test(col)).toBe(true);
  });

  it("keeps the columns the app needs", () => {
    expect(NEEDED.filter((c) => SENSITIVE_COLUMN.test(c))).toEqual([]);
  });

  it("allow-listed entities keep only listed columns, even ones Bromcom adds later", () => {
    const row = { staffID: 1, workEmail: "a@bga.ge", bankAccountNumber: "x", someNewColumn: "y" };
    expect(filterColumns("Staff", row)).toEqual({ staffID: 1, workEmail: "a@bga.ge" });
  });

  it("no allow-listed column is itself sensitive", () => {
    for (const [entity, cols] of Object.entries(ALLOWED_COLUMNS)) for (const c of cols) expect(SENSITIVE_COLUMN.test(c), `${entity}.${c}`).toBe(false);
  });

  it("other entities keep everything except sensitive columns", () => {
    expect(filterColumns("BehaviourEventRecords", { eventRecordID: 1, comment: "ok", internalComment: "secret" })).toEqual({ eventRecordID: 1, comment: "ok" });
  });

  it("custom field values are stored only for allow-listed, non-sensitive fields", () => {
    const env = { UDF_ALLOWED_FIELDS: "House colour, Medical notes" };
    expect(rowAllowed("UserDefinedFieldsData", { userDefinedFieldTypeName: "House colour" }, env)).toBe(true);
    expect(rowAllowed("UserDefinedFieldsData", { userDefinedFieldTypeName: "Medical notes" }, env)).toBe(false);
    expect(rowAllowed("UserDefinedFieldsData", { userDefinedFieldTypeName: "Allergies" }, env)).toBe(false);
    expect(rowAllowed("UserDefinedFieldsData", { userDefinedFieldTypeName: "House colour" }, {})).toBe(false);
    expect(rowAllowed("Students", { studentID: 1 }, {})).toBe(true);
  });
});
