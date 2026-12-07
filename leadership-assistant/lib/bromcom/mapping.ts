/**
 * Bromcom columns -> the app's data model (db/school.ts).
 *
 * Column names come from Bromcom's published API description (docs/bromcom-v2-columns.md), not
 * from guesses. Before each table is rebuilt, the transform checks every plain column used here
 * against the columns the last sandbox sync actually returned, and refuses to build if one is
 * missing. Rules that interpret values (which marks count as late, which grade set is DP, which
 * behaviour types are negative) are marked "(verify)" and are checked on sandbox data in the
 * phase 2 sample checks (DECISIONS.md D32).
 *
 * Entry format: target (model table), source (Bromcom entity, raw table alias d), columns
 * (model column -> Bromcom column, or "sql:<expression>"), optional where / join / orderBy.
 * Values are cast to the model column's type; empty strings become NULL. Several entries for one
 * target are inserted in order and the first row for a key wins.
 */
export interface TableMapping {
  target: string;
  source: string;
  columns: Record<string, string>;
  where?: string;
  join?: string;
  orderBy?: string;
}

const t = (col: string) => `nullif(d.data->>'${col}', '')`;
/** Bromcom date-times are ISO strings; take the date part. */
const day = (col: string) => `sql:left(${t(col)}, 10)`;
/** Rows still current (no end date, or ending today or later). */
const current = (col = "endDate") => `(${t(col)} is null or left(d.data->>'${col}', 10) >= to_char(current_date, 'YYYY-MM-DD'))`;
const truthy = (expr: string) => `lower(coalesce(${expr}, '')) in ('true', 'yes', 'y', '1')`;

/** House, gender and year and month of birth from the student's StudentFlatView row(s), as fv.* (D62). */
const FLAT_JOIN = `left join lateral (
        select max(nullif(f.data->>'houseName', '')) as house, max(nullif(f.data->>'genderDescription', '')) as gender,
          max(nullif(f.data->>'birthMonth', '')) as birth_month
        from bromcom_student_flat_view f where f.data->>'studentID' = d.data->>'studentID'
      ) fv on true`;
/** SEN text: Bromcom's description first (the readable form), its short name otherwise. */
const described = (name: string, description: string) => `sql:coalesce(${t(description)}, ${t(name)})`;

/** The Marks list entry for a row's mark (the one in force), so meanings come from Bromcom's own list. */
const MARK_JOIN = `left join lateral (select m.data from bromcom_marks m where m.data->>'mark' = d.data->>'mark' order by (m.data->>'endDate') is null desc, m.data->>'startDate' desc limit 1) mk on true`;
/** (verify) present | late | absent | other, from the Marks list's flags and names, not from the mark letter. */
const MARK_CASE = `sql:case
          when d.data->>'mark' is null or d.data->>'mark' = '' then 'other'
          when lower(coalesce(mk.data->>'markMeaningName', '')) like '%late%' or lower(coalesce(mk.data->>'markName', '')) like '%late%' or ${truthy("mk.data->>'unAuthorisedLate'")} then 'late'
          when ${truthy("mk.data->>'absentKeyMark'")} or lower(coalesce(mk.data->>'markMeaningName', '')) like '%absen%' then 'absent'
          when ${truthy("mk.data->>'physicallyPresent'")} or ${truthy("mk.data->>'presentKeyMark'")} then 'present'
          else 'other' end`;

export const MAPPINGS: TableMapping[] = [
  // ---- People and structure ----
  {
    target: "students",
    source: "Students",
    columns: {
      id: "studentID",
      full_name: `sql:coalesce(${t("preferredFullName")}, ${t("legalFullName")}, concat_ws(' ', d.data->>'firstName', d.data->>'lastName'))`,
      first_name: `sql:coalesce(${t("preferredFirstName")}, ${t("firstName")})`,
      last_name: `sql:coalesce(${t("preferredLastName")}, ${t("lastName")})`,
      year_group_id: "yearGroupID",
      tutor_group_id: "tutorGroupID",
      on_roll: `sql:${current()}`,
      joined_on: day("startDate"),
      left_on: day("endDate"),
      gender: `sql:(select case when g in ('m', 'male') then 'male' when g in ('f', 'female') then 'female' else g end
        from (select lower(coalesce(${t("gender")}, fv.gender)) as g) x)`,
      house: `sql:fv.house`,
      // Reduced before storage (privacy.ts): "2013-04", never the day.
      birth_month: `sql:coalesce(${t("birthMonth")}, fv.birth_month)`,
    },
    join: FLAT_JOIN,
  },
  {
    target: "staff",
    source: "Staff",
    columns: {
      id: "staffID",
      full_name: `sql:coalesce(${t("preferredFullName")}, ${t("legalFullName")}, concat_ws(' ', d.data->>'firstName', d.data->>'lastName'))`,
      email: `sql:lower(${t("workEmail")})`,
      // Bromcom keeps everyone who ever worked at the school; only these are current staff.
      current: `sql:${current()}`,
      left_on: day("endDate"),
      job_title: "jobTitle",
      staff_type: `sql:(select f.data->>'staffType' from bromcom_staff_flat_view f where f.data->>'employeeID' = d.data->>'staffID' and nullif(f.data->>'staffType', '') is not null limit 1)`,
      is_supply: `sql:${truthy("d.data->>'isSupplyStaff'")}`,
    },
  },
  {
    target: "year_groups",
    source: "YearGroups",
    columns: { id: "yearGroupID", name: `sql:coalesce(${t("yearGroupName")}, ${t("yearGroupDescription")})` },
  },
  {
    target: "tutor_groups",
    source: "Students",
    columns: {
      id: "tutorGroupID",
      name: `sql:coalesce(${t("tutorGroup")}, d.data->>'tutorGroupID')`,
      year_group_id: "yearGroupID",
      tutor_staff_id: `sql:(select st.id from bromcom_staff st join bromcom_student_flat_view f on f.data->>'studentID' = d.data->>'studentID' where st.data->>'staffCode' = f.data->>'mainTutorStaffCode' limit 1)`,
    },
    where: `${t("tutorGroupID")} is not null`,
  },
  { target: "departments", source: "Departments", columns: { id: "departmentID", name: `sql:coalesce(${t("collectionName")}, d.data->>'departmentID')` } },
  {
    target: "subjects",
    source: "Subjects",
    columns: {
      id: "subjectID",
      name: `sql:coalesce(${t("subjectName")}, ${t("subjectDescription")}, d.data->>'subjectID')`,
      department_id: `sql:(select dd.data->>'departmentID' from bromcom_departments dd where dd.data->>'subjectID' = d.data->>'subjectID' limit 1)`,
    },
  },
  {
    target: "classes",
    source: "YearGroupSubjectClasses",
    columns: { id: "classID", name: `sql:coalesce(${t("className")}, d.data->>'classID')`, subject_id: "subjectID", year_group_id: "yearGroupID" },
    where: current(),
  },
  {
    target: "classes",
    source: "SubjectClasses",
    columns: { id: "classID", name: `sql:coalesce(${t("classDescription")}, d.data->>'classID')`, subject_id: "subjectID" },
    where: `${t("classID")} is not null and ${current()}`,
  },
  {
    target: "class_teachers",
    source: "YearGroupSubjectTeachers",
    columns: { class_id: "classID", staff_id: "teacherID" },
    where: current(),
  },
  {
    target: "class_teachers",
    source: "TimeTable",
    columns: { class_id: "classID", staff_id: "staffID" },
    where: `${t("classID")} is not null and ${t("staffID")} is not null`,
  },
  {
    target: "class_students",
    source: "YearGroupSubjectStudents",
    columns: { class_id: "classID", student_id: "studentID" },
    where: current(),
  },

  // ---- SEN register and addresses (D62) ----
  {
    target: "student_sen",
    source: "SENStudents",
    columns: {
      id: "sql:d.id",
      student_id: "studentID",
      provision: described("provisionName", "provisionDescription"),
      category: described("provisionCategoryName", "provisionCategoryDescription"),
      broad_area: "broadAreaOfNeedType",
      starts_on: day("startDate"),
      ends_on: day("endDate"),
      review_on: day("reviewDate"),
    },
    where: `${t("studentID")} is not null`,
  },
  {
    // Bromcom returns a row for every student; only rows with a need type are needs.
    target: "student_sen_needs",
    source: "SENStudentNeeds",
    columns: {
      id: "sql:d.id",
      student_id: "studentID",
      need_type: described("needTypeName", "needTypeDescription"),
      priority: "priority",
      starts_on: day("startDate"),
      ends_on: day("endDate"),
    },
    where: `${t("studentID")} is not null and coalesce(${t("needTypeDescription")}, ${t("needTypeName")}) is not null`,
  },
  {
    // Street level only: the reduced values privacy.ts keeps (no house or flat numbers). A building or
    // area name counts only when at least 3 students share it, so it cannot point at one family.
    target: "student_addresses",
    source: "StudentFlatView",
    columns: {
      student_id: "studentID",
      town: `sql:${t("addressTown")}`,
      locality: `sql:${t("addressLocality")}`,
      street: `sql:${t("addressStreet")}`,
      building: `sql:case when (select count(distinct f.data->>'studentID') from bromcom_student_flat_view f
          where lower(f.data->>'addressBuilding') = lower(d.data->>'addressBuilding')) >= 3 then ${t("addressBuilding")} end`,
      street_name: `sql:${t("addressStreetName")}`,
    },
    where: `${t("studentID")} is not null and coalesce(${["addressTown", "addressLocality", "addressStreet", "addressBuilding", "addressStreetName"].map(t).join(", ")}) is not null`,
    orderBy: "d.id",
  },

  // ---- Timetable and cover ----
  {
    target: "lessons",
    source: "TimeTable",
    columns: {
      id: `sql:concat(d.data->>'calendarID', '-', d.data->>'classID')`,
      class_id: "classID",
      staff_id: "staffID",
      room: "locationName",
      lesson_date: day("periodStartDate"),
      period: `sql:coalesce(${t("periodDisplayName")}, ${t("periodName")}, '?')`,
      starts_at: `sql:substr(d.data->>'periodStartDate', 12, 8)`,
      ends_at: `sql:substr(d.data->>'periodEndDate', 12, 8)`,
    },
    where: `${t("classID")} is not null`,
  },
  {
    target: "staff_absences",
    source: "StaffAbsences",
    columns: {
      id: "staffAbsenceID",
      staff_id: "employeeID",
      starts_on: day("startDate"),
      ends_on: `sql:left(coalesce(${t("endDate")}, d.data->>'startDate'), 10)`,
      reason: `sql:coalesce(${t("staffAbsenceTypeDescription")}, ${t("staffAbsenceCodeDescription")})`,
    },
  },
  {
    target: "cover_lessons",
    source: "StaffCovers",
    columns: {
      id: "coverID",
      lesson_date: day("coverDate"),
      period: "periodName",
      activity: "coveredActivity",
      absent_staff_id: "coveredEmployeeID",
      cover_staff_id: "coveringEmployeeID",
    },
  },

  // ---- Attendance: lesson marks, and AM/PM session marks ----
  {
    target: "attendance_marks",
    source: "Attendances",
    join: MARK_JOIN,
    columns: {
      id: "attendanceID",
      student_id: "studentID",
      class_id: "collectionID",
      lesson_id: `sql:concat(d.data->>'calendarID', '-', d.data->>'collectionID')`,
      lesson_date: day("calendarStartDate"),
      period: "calendarName",
      mark: MARK_CASE,
      code: "mark",
      reason: `sql:coalesce(${t("markSubcode")}, ${t("markMeaningDescription")})`,
    },
    // Lesson registers only: the collection must be a teaching class, not a tutor group.
    where: `exists (select 1 from school.classes c where c.id = d.data->>'collectionID')`,
  },
  {
    // The AM and PM registration of each school day (D59). BGA has these from 2025/26; lesson marks from 2026/27.
    target: "session_marks",
    source: "Attendances",
    join: MARK_JOIN,
    columns: {
      id: "attendanceID",
      student_id: "studentID",
      group_id: "collectionID",
      session_date: day("calendarStartDate"),
      session: `sql:upper(${t("calendarName")})`,
      mark: MARK_CASE,
      code: "mark",
      reason: `sql:coalesce(${t("markSubcode")}, ${t("markMeaningDescription")})`,
    },
    where: `upper(coalesce(d.data->>'calendarName', '')) in ('AM', 'PM')`,
  },

  // ---- Assessment ----
  {
    target: "grade_sets",
    source: "AssessmentGradeSets",
    columns: {
      id: "gradeSetID",
      name: `sql:coalesce(${t("gradesetName")}, ${t("description")}, d.data->>'gradeSetID')`,
      // (verify) Name first, then the shape of the grades: 1-7 -> DP, 1-10 -> Georgian, A*-U -> Cambridge.
      scale: `sql:(select case
          when coalesce(d.data->>'gradesetName', '') ~* '(^|[^a-z])(dp|ib)([^a-z]|$)|diploma' then 'dp'
          when coalesce(d.data->>'gradesetName', '') ~* 'georgia|national' then 'georgian'
          when coalesce(d.data->>'gradesetName', '') ~* 'cambridge|igcse|a ?level|checkpoint' then 'cambridge'
          when count(*) = 0 then 'other'
          when bool_and(g.data->>'grade' ~ '^[0-9]+$') and max(case when g.data->>'grade' ~ '^[0-9]+$' then (g.data->>'grade')::int end) <= 7 then 'dp'
          when bool_and(g.data->>'grade' ~ '^[0-9]+$') and max(case when g.data->>'grade' ~ '^[0-9]+$' then (g.data->>'grade')::int end) <= 10 then 'georgian'
          when bool_and(upper(g.data->>'grade') ~ '^(A\\*|[A-GU]|X|N/?A)$') then 'cambridge'
          else 'other' end
        from bromcom_assessment_grade_set_grades g
        join bromcom_assessment_grade_set_versions v on v.data->>'gradeSetVersionID' = g.data->>'gradeSetVersionID'
        where v.data->>'gradeSetID' = d.data->>'gradeSetID')`,
    },
  },
  {
    target: "grade_set_grades",
    source: "AssessmentGradeSetGrades",
    join: `join bromcom_assessment_grade_set_versions v on v.data->>'gradeSetVersionID' = d.data->>'gradeSetVersionID'`,
    columns: {
      grade_set_id: `sql:v.data->>'gradeSetID'`,
      grade: "grade",
      // (verify) Bromcom's grade value; higher is better.
      points: "value",
    },
    where: `${t("grade")} is not null`,
    // Current grade set version first, so its values win.
    orderBy: `(v.data->>'endDate') is null desc, v.data->>'startDate' desc`,
  },
  {
    target: "assessments",
    source: "AssessmentMarksheets",
    join: `join bromcom_assessment_template_columns tc on tc.data->>'templateID' = d.data->>'templateID' and nullif(tc.data->>'assessmentColumnID', '') is not null
      left join bromcom_assessment_assessment_columns ac on ac.id = tc.data->>'assessmentColumnID'
      left join bromcom_assessment_assessment_collections col on col.id = tc.data->>'assessmentCollectionID'`,
    columns: {
      id: `sql:concat(d.data->>'marksheetID', '-', tc.data->>'assessmentColumnID')`,
      name: `sql:coalesce(nullif(tc.data->>'columnHeadingText', ''), nullif(ac.data->>'columnHeading', ''), nullif(ac.data->>'assessmentColumnName', ''), d.data->>'marksheetName')`,
      class_id: "collectionID",
      subject_id: `sql:(select y.data->>'subjectID' from bromcom_year_group_subject_classes y where y.data->>'classID' = d.data->>'collectionID' limit 1)`,
      // (verify) BGA names its columns "Summative n" / "Formative n".
      kind: `sql:case when concat(tc.data->>'columnHeadingText', ' ', ac.data->>'columnHeading', ' ', ac.data->>'assessmentColumnName') ~* 'summative' then 'summative'
          when concat(tc.data->>'columnHeadingText', ' ', ac.data->>'columnHeading', ' ', ac.data->>'assessmentColumnName') ~* 'formative' then 'formative' else 'other' end`,
      semester: `sql:coalesce(nullif(col.data->>'resultsetName', ''), nullif(col.data->>'reportLabel', ''))`,
      grade_set_id: `sql:ac.data->>'gradeSetID'`,
      lock_on: `sql:left(nullif(col.data->>'lockedDate', ''), 10)`,
      signed_off: `sql:${truthy("col.data->>'locked'")}`,
    },
    where: `not (${truthy("tc.data->>'isHidden'")})`,
  },
  {
    target: "results",
    source: "AssessmentResults",
    columns: {
      id: "resultID",
      assessment_id: `sql:concat(d.data->>'marksheetID', '-', d.data->>'assessmentColumnID')`,
      student_id: "studentID",
      grade: "result",
      points: "gradeValue",
      grade_set_id: `sql:(select c.data->>'gradeSetID' from bromcom_assessment_assessment_columns c where c.id = d.data->>'assessmentColumnID')`,
      entered_at: "enteredDate",
    },
    where: `${t("marksheetID")} is not null and (${truthy("d.data->>'isGrade'")} or ${truthy("d.data->>'isMarkSet'")})`,
  },
  {
    target: "result_comments",
    source: "AssessmentResults",
    columns: {
      id: "resultID",
      student_id: "studentID",
      assessment_id: `sql:concat(d.data->>'marksheetID', '-', d.data->>'assessmentColumnID')`,
      subject_id: "templateSubjectID",
      comment: "result",
      created_at: "enteredDate",
    },
    // Free-text columns (neither a grade nor a mark) are report comments.
    where: `${t("result")} is not null and not (${truthy("d.data->>'isGrade'")} or ${truthy("d.data->>'isMarkSet'")})`,
  },

  // ---- Behaviour ----
  {
    target: "behaviour_events",
    source: "BehaviourEventRecords",
    join: `left join bromcom_behaviour_events e on e.id = d.data->>'eventID'
      left join bromcom_behaviour_event_types ty on ty.id = e.data->>'eventTypeID'
      left join lateral (
        select c.data->>'categoryName' as name from bromcom_behaviour_event_categories c
        where c.data->>'eventID' = d.data->>'eventID'
        order by (nullif(c.data->>'eventCategoryEndDate', '') is null) desc, c.data->>'eventCategoryStartDate' desc limit 1
      ) cat on true`,
    columns: {
      id: `sql:concat(d.data->>'eventRecordID', '-', d.data->>'studentID')`,
      student_id: "studentID",
      event_date: day("eventDate"),
      type_name: `sql:coalesce(nullif(e.data->>'eventName', ''), nullif(ty.data->>'eventTypeName', ''), 'Event')`,
      // Bromcom's own category of the event (BehaviourEventCategories, DECISIONS D56); without one, the sign of
      // the points; the event type's name is a last resort from the sandbox, whose types were named Positive / Negative
      // (BGA's are Primary / Secondary, a school phase).
      category: `sql:case
          when lower(cat.name) in ('positive', 'negative', 'neutral') then lower(cat.name)
          when (d.data->>'adjustment') ~ '^-?[0-9]+$' and (d.data->>'adjustment')::int > 0 then 'positive'
          when (d.data->>'adjustment') ~ '^-?[0-9]+$' and (d.data->>'adjustment')::int < 0 then 'negative'
          when coalesce(ty.data->>'eventTypeName', '') ~* 'positive|achievement|reward|merit|praise' then 'positive'
          when coalesce(ty.data->>'eventTypeName', '') ~* 'negative|behaviour|sanction|incident|concern|detention' then 'negative'
          else 'neutral' end`,
      points: "adjustment",
      staff_id: "ownerID",
      class_id: "classID",
      comment: "comment",
    },
  },
  {
    target: "detentions",
    source: "StudentDetentions",
    columns: {
      id: "detentionID",
      student_id: "studentID",
      detention_date: day("detentionStartDate"),
      status: `sql:coalesce(${t("mark")}, ${t("isDetentionScheduled")})`,
    },
    where: `${t("detentionStartDate")} is not null`,
  },
];
