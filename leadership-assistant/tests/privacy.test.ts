import { describe, expect, it } from "vitest";
import { ALLOWED_COLUMNS, birthMonth, DENY_EXEMPT, DERIVED_COLUMNS, filterColumns, placeName, rowAllowed, SENSITIVE_COLUMN, streetName } from "@/lib/bromcom/privacy";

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
  "needNote", "studentMainFlatNameNumber", "studentMainBuildingNameNumber", "studentMainLocality", "studentMainAdministrativeArea",
  "ageYears", "ageYearsMonths", "monthofBirthNumber",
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

  it("no allow-listed column is itself sensitive, apart from the SEN register columns the school chose to keep (D62)", () => {
    for (const [entity, cols] of Object.entries(ALLOWED_COLUMNS))
      for (const c of cols) if (!DENY_EXEMPT[entity]?.includes(c)) expect(SENSITIVE_COLUMN.test(c), `${entity}.${c}`).toBe(false);
  });

  it("an exemption only ever applies to an allow-listed column of an allow-listed entity", () => {
    for (const [entity, cols] of Object.entries(DENY_EXEMPT)) for (const c of cols) expect(ALLOWED_COLUMNS[entity], `${entity}.${c}`).toContain(c);
  });

  it("the SEN register keeps provision and need types, never the need notes", () => {
    expect(filterColumns("SENStudentNeeds", { studentID: 1, needTypeName: "SPLD", needTypeDescription: "Specific Learning Difficulty", needNote: "private", priority: "1" })).toEqual({
      studentID: 1, needTypeName: "SPLD", needTypeDescription: "Specific Learning Difficulty", priority: "1",
    });
    expect(filterColumns("SENStudents", { studentID: 1, provisionDescription: "SEN Support", broadAreaOfNeedType: "Cognition and Learning", notes: "private" })).toEqual({
      studentID: 1, provisionDescription: "SEN Support", broadAreaOfNeedType: "Cognition and Learning",
    });
    // The exemption is for the SEN entities only.
    expect(filterColumns("StudentFlatView", { studentID: 1, provisionName: "K", senNeedList: "x" })).toEqual({ studentID: 1 });
  });

  it("keeps a student's year and month of birth and street-level address, never the full values", () => {
    const row = {
      studentID: 1, houseName: "Rustaveli", dateOfBirth: "2013-04-02T00:00:00", studentMainFlatNameNumber: "Chavchavadze Ave. 37, apt 15",
      studentMainBuildingNameNumber: "Vake 2", studentMainStreet: "Vake-Saburtalo", studentMainLocality: "Tbilisi", studentMainTown: "Tbilisi",
      studentMainPostCode: "0179", studentMainAddress: "Chavchavadze Ave. 37, apt 15, Vake, Tbilisi", ageYears: 13, monthofBirthNumber: 4,
    };
    expect(filterColumns("StudentFlatView", row)).toEqual({
      studentID: 1, houseName: "Rustaveli", birthMonth: "2013-04", addressTown: "Tbilisi", addressLocality: "Tbilisi",
      addressStreet: "Vake-Saburtalo", addressBuilding: "Vake", addressStreetName: "Chavchavadze Avenue",
    });
    expect(filterColumns("Students", { studentID: 1, dateOfBirth: "2013-04-02T00:00:00" })).toEqual({ studentID: 1, birthMonth: "2013-04" });
    for (const entity of Object.keys(DERIVED_COLUMNS)) for (const k of Object.keys(DERIVED_COLUMNS[entity])) expect(ALLOWED_COLUMNS[entity], k).not.toContain(k);
  });

  it("year and month of birth only from a real date", () => {
    expect(birthMonth("2013-04-02T00:00:00")).toBe("2013-04");
    expect(birthMonth("2013-04-02")).toBe("2013-04");
    for (const bad of ["2013-13-02", "02/04/2013", "", null, undefined, "1899-01-01"]) expect(birthMonth(bad), String(bad)).toBeNull();
  });

  it.each([
    ["Chavchavadze Ave. 37, apt 15", "Chavchavadze Avenue"],
    ["12 Abashidze Street, Apt 4", "Abashidze Street"],
    ["Mtskheta street N 8, flat 15", "Mtskheta Street"],
    ["Tsinandali str. #3", "Tsinandali Street"],
    ["Paliashvili St. 32/34, Ap. 5", "Paliashvili Street"],
    ["Saburtalo, Pekini Ave 24", "Pekini Avenue"],
    ["Kazbegi Avenue 24b, flat 7", "Kazbegi Avenue"],
    ["I. Chavchavadze Avenue #23 Flat 15", "Chavchavadze Avenue"],
    ["Vazha - Pshavela ave., 45 (entrance 2, floor 5)", "Vazha-Pshavela Avenue"],
    ["Kipshidze 2nd blind alley 7", "Kipshidze Blind Alley"],
    ["Chavchavadze 37 apt 15", "Chavchavadze"],
    ["Apt 5, Building 3, Gldani micro-district 3", "Gldani Micro-district"],
    ["ჭავჭავაძის გამზ. 37, ბინა 15", "ჭავჭავაძის გამზ"],
    // No street in the line: nothing is kept rather than a building or complex name.
    ["Lisi Green Town, building 5, apt 23", null],
    ["Tbilisi", null],
    ["", null],
  ])("street from %j", (line, street) => {
    expect(streetName(line)).toBe(street);
  });

  it("never keeps a number in an address value", () => {
    for (const v of ["Archi Residence 2", "Bagebi, #5", "Digomi 9th micro-district", "Block 3, N4", "Building 12a"]) {
      const out = placeName(v);
      expect(out ?? "", v).not.toMatch(/\d/);
    }
    expect(placeName("Archi Residence 2")).toBe("Archi Residence");
    expect(placeName("vashlijvari")).toBe("Vashlijvari");
    expect(placeName("Building 12a")).toBeNull();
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
