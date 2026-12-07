/**
 * What is never stored (spec sections 4 and 8, as changed by the school in DECISIONS D62): finance
 * and payroll, bank details, background checks, safeguarding, medical, SEN notes, contacts' phones
 * and addresses, full addresses with house and flat numbers, full dates of birth, photos, plus other
 * special-category data (ethnicity, religion, nationality, disability, care status, free meals).
 *
 * Three layers, applied to every row before it is written:
 * 1) For entities that carry personal details, an allow-list: only these columns are kept, so a
 *    column Bromcom adds later is dropped by default.
 * 2) For every entity, a deny pattern on column names as a safety net. A few allow-listed SEN
 *    columns are exempt from it by name (DENY_EXEMPT), by the school's decision (D62).
 * 3) Reduced values (DERIVED_COLUMNS): year and month of birth instead of the date of birth, and
 *    street and area names instead of the address. They are worked out here from the row Bromcom
 *    sent; the full values are then dropped like any other sensitive column.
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
  // The SEN register (D62): provision, its category, the broad area of need and the need types.
  // Bromcom's free-text need notes (needNote) are never stored.
  SENStudents: [
    "studentID", "studentProvisionID", "provisionID", "provisionName", "provisionDescription", "provisionCategoryName",
    "provisionCategoryDescription", "broadAreaOfNeedType", "startDate", "endDate", "reviewDate",
  ],
  SENStudentNeeds: ["studentID", "needTypeID", "needTypeName", "needTypeDescription", "priority", "startDate", "endDate"],
};

/** Allow-listed columns that the safety net below would drop by name, kept by the school's decision (D62). */
export const DENY_EXEMPT: Record<string, string[]> = {
  SENStudents: ["studentProvisionID", "provisionID", "provisionName", "provisionDescription", "provisionCategoryName", "provisionCategoryDescription"],
};

/** Safety net for every entity. Matches column names, case-insensitive. */
export const SENSITIVE_COLUMN =
  /bank|sortcode|nationalinsurance|payroll|salary|basepay|payrate|paydecision|medical|illness|sen(need|primary|status)|provision|disabilit|doctor|surgery|nhs|bloodgroup|photo|image|contact\d|contactlist|siblinglist|parentaladdressee|parentalsalutation|emergencycontact|address|postcode|street|town|locality|buildingname|flatname|administrativearea|telephone|phone|sms|homeemail|alltimeemail|otheremail|studentemail|ethnic|religio|nationality|birthcountry|refugee|gypsy|pregnan|incare|careplan|caretype|caringauthority|adoptedfromcare|fsm|freemeal|premium|deprivation|dateofbirth|birthday|ageyears|monthofbirth|internalcomment|privatenotes|neednote|safeguard|exclusion|excludedsessions|excludeddays|genderidentity|pronoun|vehicle/i;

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
  const exempt = DENY_EXEMPT[entity] ?? [];
  const out: BromcomRow = {};
  for (const [k, v] of Object.entries(row)) {
    if (allow && !allow.includes(k)) continue;
    if (SENSITIVE_COLUMN.test(k) && !exempt.includes(k)) continue;
    out[k] = v;
  }
  for (const [k, reduce] of Object.entries(DERIVED_COLUMNS[entity] ?? {})) {
    const v = reduce(row);
    if (v !== null) out[k] = v;
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------
 * Reduced values (D62). Each is worked out from the row Bromcom sent, before anything is stored.
 * ---------------------------------------------------------------------------------------------- */

/** Year and month of birth ("2013-04") from a date of birth; the day is never kept. */
export function birthMonth(v: unknown): string | null {
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(String(v ?? "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return year >= 1900 && year <= 2100 && month >= 1 && month <= 12 ? `${m[1]}-${m[2]}` : null;
}

/** Words that only point at a flat, floor or entrance: dropped wherever they appear. */
const UNIT_WORD =
  /^(apt|apts|apartment|apartments|appt|ap|flat|flats|fl|suite|ste|floor|flr|storey|entrance|entr|ent|porch|room|rm|korpus|korpusi|bina|sadarbazo|sartuli|no|nr|num|number|ბინა|სართული|სადარბაზო|კორპუსი|ოთახი)$/i;
/** Words that point at one building when a number goes with them ("building 5", "block 2"). */
const BUILDING_WORD = /^(building|bldg|bld|block|blk|house|unit|tower|corpus|section|სახლი|ბლოკი)$/i;
/** Street types. A part of an address line with one of these is the street. */
const STREET_WORD =
  /^(street|streets|st|str|avenue|ave|av|road|rd|lane|ln|alley|blind|deadend|dead-end|turn|highway|hwy|embankment|square|sq|boulevard|blvd|passage|ascent|descent|kucha|gamziri|shesakhvevi|chikhi|aghmarti|ქუჩა|ქ|გამზირი|გამზ|შესახვევი|ჩიხი|აღმართი|ხეივანი|მოედანი|სანაპირო)$/i;
const ABBREVIATIONS: Record<string, string> = {
  st: "Street", str: "Street", ave: "Avenue", av: "Avenue", rd: "Road", ln: "Lane", hwy: "Highway", blvd: "Boulevard", sq: "Square",
};
const NOT_A_LETTER = /[^A-Za-z\u00C0-\u024F\u10A0-\u10FF'-]/g;

/**
 * One part of an address (between commas) as words, without anything that points at a house:
 * numbers ("37", "15a", "N12", "#3"), flat and floor words, building words next to a number,
 * and single letters (house letters, initials).
 */
function placeWords(part: string): { words: string[]; hadNumber: boolean } {
  const raw = part.split(/\s+/).filter(Boolean);
  const numberAt = (i: number) => i >= 0 && i < raw.length && /\d/.test(raw[i]);
  const words: string[] = [];
  raw.forEach((w, i) => {
    if (/\d/.test(w)) return;
    const bare = w.replace(NOT_A_LETTER, "").replace(/^[-']+|[-']+$/g, "");
    if (bare.length < 2 || UNIT_WORD.test(bare)) return;
    if (BUILDING_WORD.test(bare) && (numberAt(i - 1) || numberAt(i + 1))) return;
    const abbreviation = ABBREVIATIONS[bare.toLowerCase()];
    // Latin words written all in lower case get a capital; Georgian script has no capitals.
    words.push(abbreviation ?? (/^[a-z][a-z'-]*$/.test(bare) ? bare[0].toUpperCase() + bare.slice(1) : bare));
  });
  return { words, hadNumber: raw.some((w) => /\d/.test(w)) };
}

function addressParts(v: unknown): { words: string[]; hadNumber: boolean }[] {
  const s = String(v ?? "").normalize("NFC").replace(/\s+/g, " ").replace(/ ?- ?/g, "-").trim();
  return s ? s.split(/[,;()]/).map(placeWords).filter((p) => p.words.length > 0) : [];
}

function joinParts(parts: { words: string[] }[]): string | null {
  const out = parts.map((p) => p.words.join(" ")).join(", ").slice(0, 80).trim();
  return out || null;
}

/** An area name (town, locality, district, neighbourhood) with any number and house marker removed. */
export function placeName(v: unknown): string | null {
  return joinParts(addressParts(v));
}

/**
 * The street from an address line ("Chavchavadze Ave. 37, apt 15" -> "Chavchavadze Avenue").
 * Keeps the parts with a street type, or else the parts that carried the house number; never the
 * numbers themselves. Null when no part looks like a street.
 */
export function streetName(v: unknown): string | null {
  const parts = addressParts(v);
  const streets = parts.filter((p) => p.words.some((w) => STREET_WORD.test(w)));
  return joinParts(streets.length ? streets : parts.filter((p) => p.hadNumber));
}

type Reduce = (row: BromcomRow) => string | null;

/** Reduced values stored in place of sensitive columns, per entity (D62). */
export const DERIVED_COLUMNS: Record<string, Record<string, Reduce>> = {
  Students: { birthMonth: (r) => birthMonth(r.dateOfBirth) },
  StudentFlatView: {
    birthMonth: (r) => birthMonth(r.dateOfBirth),
    // Bromcom's address fields as BGA fills them in; the first address line becomes a street name.
    addressTown: (r) => placeName(r.studentMainTown),
    addressLocality: (r) => placeName(r.studentMainLocality),
    addressStreet: (r) => placeName(r.studentMainStreet),
    addressBuilding: (r) => placeName(r.studentMainBuildingNameNumber),
    addressStreetName: (r) => streetName(r.studentMainFlatNameNumber),
  },
};

/** Rows of an entity that may be stored at all. */
export function rowAllowed(entity: string, row: BromcomRow, env?: Record<string, string | undefined>): boolean {
  if (entity === "UserDefinedFieldsData") return udfAllowed(row, env);
  return true;
}
