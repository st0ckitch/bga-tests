# Bromcom v2 columns (from Bromcom's published API description)

Source: `https://api.bromcomcloud.com/swagger/v2/swagger.json` ("Bromcom.Partner.Data.Api 2.0"),
read on 2 Dec 2026. Regenerate with `node scripts/swagger-columns.mjs` (needs network access to
Bromcom). Every endpoint below takes `entityFilter` and `schoolId` as query parameters and
`ApplicationId` / `ApplicationSecret` as headers. `?` = nullable.

These are the documented names. The first sandbox sync records the columns actually returned in
`sync_runs.columns` (admin Sync status page); if they differ, the sandbox wins.

Columns in ~~strikethrough~~ are sensitive and are **never stored** (spec section 4/8 as changed by
DECISIONS D62: bank, payroll, medical, SEN notes, contacts' phones and addresses, full addresses and
dates of birth, photos, and other special-category data). A few are kept only in a reduced form
(D62): the date of birth as year and month, and the student's address at street level with every
number removed. See `lib/bromcom/privacy.ts`.

## People and structure

- **Students**: studentID(int32), upn?, admissionNumber?, salutation?, startDate(date-time), endDate(date-time?), firstName?, middleName?, lastName?, legalFullName?, preferredFullName?, formerLastName?, preferredFirstName?, preferredLastName?, ~~dateOfBirth~~ (kept as year and month only, D62), gender?, ~~bloodGroup~~, ~~nhsNumber~~, ~~ethnicityID~~, ~~ethnicity~~, ~~nationality~~, ~~photoFileName~~, prefix?, giftedAndTalented?, englishProficiencyDescription?, birthCertificateSeen, honours?, formerUPN?, uci?, uln?, schoolUniqueReferenceNumber?, examNumber?, empty?, yearGroup?, tutorGroup?, yearGroupID?, tutorGroupID?, connexionsAgreementStateCode?, connexionsAgreement?, numberOfPositiveEvents?, numberOfNegativeEvents?, nCyearActual?, ~~isPregnantStudent~~, isStudentPaidUniformAllowance, familyStructureDescription?, nationalCurriculumDescription?, inYear, laInYearText?, homeLA?, recoupmentLA?, twoYearOldFundTypeDescription?, ~~adoptedFromCareTypeName~~, ~~adoptedFromCareTypeDescription~~, ~~pupilPremiumFlag~~, ~~everFSM6Flag~~, chronologicalYeargroup?, mailingPoint, thirtyHourCode?, ~~hasDisabilityLivingAllowance~~, hasFreeEarlyEducation?
- **StudentFlatView** (about 250 columns; only the allow-listed ones are stored): studentID(int32), student_ID, genderCode?, genderDescription?, firstName?, lastName?, legalFullName?, middleName?, preferredFirstName?, preferredLastName?, preferredFullName?, admissionNumber?, dateOfEntry(date-time), dateOfLeaving?, enrolmentStartDate?, enrolmentEndDate?, enrolmentStateName?, enrolmentStateDescription?, hasEverLeft?, isLeaver?, yearGroup?, headOfYear?, houseName?, headOfHouse?, mainTutor?, mainTutorStaffCode?, tutorNames?, tutorGroupName?, yearName?, status?, hisHer?, heshe?, himHer?, attendance aggregates (presentPercentageWithEA?, attendancePercentageClassnoEA?, lateAttendanceCountClass?, possiblesAttendanceCountClass?, ...). Kept reduced (D62): dateOfBirth as year and month; studentMainTown, studentMainLocality, studentMainStreet and studentMainBuildingNameNumber with numbers removed; a street name from studentMainFlatNameNumber (BGA's first address line) without house or flat numbers. Not stored: contacts, the full address (studentMainAddress), the first address line itself, postcode, medical, the SEN fields (senNeedList, senPrimaryNeedCode, provision...; the register comes from the SEN endpoints below), disability, doctor/surgery, care, FSM/premium, ethnicity, nationality, religion, photo, emails and phones.
- **StudentCurrentClass**: studentID?, collectionDescription?, teacherPreferredFullName?, staffCode?, locationDescription?, combinedInfo?, startDate(date-time), endDate(date-time)
- **Staff**: staffID(int32), startDate, endDate?, staffCode?, firstName?, middleName?, lastName?, legalFullName?, preferredFullName?, formerLastName?, preferredFirstName?, preferredLastName?, ~~dateOfBirth~~, sex?, ~~bloodGroup~~, prefixDescription?, ~~nationalInsuranceNumber~~, dfesNumber?, jobTitle?, schoolReferenceNumber?, extensionNo?, schoolUniqueReferenceNumber?, ~~payrollNumber~~, previousEmployerName?, ~~bankAccountNumber~~, ~~bankAccountSortCode~~, title?, doNotIncludeInCensus?, isSupplyStaff, overseasTrainedTeacher?, considerAsFullTime?, continuousServiceStartDate?, localAuthorityStartDate?, ~~declaredDisability~~, ~~religiousAffiliationName~~, ~~religiousAffiliationDescription~~, ~~nationalInsuranceCategoryID~~, ~~nationalInsuranceCategoryName~~, workEmail?, alternativePreferredName?
- **StaffFlatView**: staffCode?, staffType?, employeeID(int32), jobTitle?, extensionNo?, dateStarted, dateLeft?, schoolStaffNumber?, ~~payrollNumber~~, dcsfTeacherNumber?, ~~nationalInsuranceNumber~~, legalfullname?, preferredFullName?, ~~photoData~~, firstName?, middleName?, lastName?, formerLastName?, preferredFirstName?, preferredLastName?, prefixDescription?, alternativeLegalNameFormat, genderCode?, genderDescription?, ~~ethnicityCode/Description~~, ~~street, town, postCode, buildingNameNumber, flatNameNumber, administrativeArea, staffAddressLabel~~, ~~priorityPhoneNumber, prioritySMSNumber~~, ~~homeEmail~~, workEmail?, ~~allTimeEmail, otherEmail~~, ~~emergencyContact1-3~~, totalHoursPerWeek?, contractRolesList?, ~~annualSalary, workforceCensusAnnualBasePay, annualSalaryWithPayScale~~, ~~dateOfBirth, daysToBirthday, ageYearsMonths, monthofBirthName~~, teacherStatusDescription?, hltaStatus?, qualifiedTeacherType?, qtsRoute?, qualificationsList?, trainingList?, userRoleList?, loginName?, windowsAccountName?, loginStartDate?, loginEndDate?, ~~vehicles~~, ~~declaredDisabilityName, medicalConditionTypesList, medicalConditionsList~~, isSupplyStaff?, doNotIncludeInCensusFlag?
- **YearGroups**: yearGroupID(int32), yearGroupName?, yearGroupDescription?, dataPermissions?, startDate, endDate?
- **Classes**: classID(int32), className?, classDescription?, startDate, endDate?, examLevelDescription?
- **SubjectClasses**: classID?, subjectID?, classDescription?, subjectDescription?, startDate, endDate?, subjectTimetableCode?, subjectGroup?, subjectClassification?
- **Subjects**: subjectID(int32), subjectName?, subjectDescription?, abbreviation?, subjectTypeDescription?, subjectCategoryDescription?, startDate, endDate?, colourCode?
- **Departments**: departmentID(int32), collectionName?, subjectID?, startDate?, endDate?, facultyName?
- **DepartmentTeachers**: departmentID(int32), startDate, endDate?, personID(int32), collectionRoleTypeDescription?
- **CollectionExecutives**: staffID(int32), collectionID(int32), collectionRoleTypeID(int32), startDate, endDate?, collectionRoleTypeDescription?
- **Users**: roleID(int32), userID(int32), firstName?, lastName?, legalFullName?, preferredFirstName?, preferredLastName?, preferredFullName?, loginName?, sessionTimeOut, startDate, endDate?, userStartDate, userEndDate?
- **UserRoles**: userID(int32), roleDescription?, startDate, endDate?, roleID(int32)

## SEN register (D62)

Names from the published API description, read 7 Dec 2026.

- **SENStudents** (one row per provision): studentID, studentProvisionID, provisionID, provisionName, provisionDescription, provisionCategoryName, provisionCategoryDescription, broadAreaOfNeedType, startDate, endDate, reviewDate, giftedAndTalented, specialClass, isResourcedProvision (the last three are not kept)
- **SENStudentNeeds** (a row for every student; need type empty when there is none): studentID, needTypeID, needTypeName, needTypeDescription, ~~needNote~~, priority, startDate, endDate

## Timetable and cover

- **TimeTable**: staffID?, locationID?, locationName?, classID?, className?, periodID(int32), periodName?, periodStartDate(date-time), periodEndDate(date-time), startDate, endDate?, dayOfWeek?, timetableDay?, periodStartTime?, periodEndTime?, weekNumber?, staffTimetableCodeName?, staffTimetableCodeDescription?, isCover(int32), timetableEntry?, weekDayPeriod?, periodDisplayName?, weekDisplayName?, collectionTimetableCalendarID?, classStaffRoom?, collectionTimetableID?, calendarID(int32)
- **StudentTimetables**: calendarModelID(int32), classID(int32), staffID?, locationID?, locationName?, studentID?, calendarID(int32), periodName?, periodStartDate, periodEndDate, dayOfWeek?, timetableDay?, periodStartTime?, periodEndTime?, weekNumber?, weekDayPeriod?, periodDisplayName?, weekDisplayName?, collectionTimetableCalendarID?, classStaffRoom?, collectionTimetableID?, isInclusion?
- **PeriodStructures**: calendarModelID(int32), calendarTypeID(int32), calendarTypeName?, calendarTypeDescription?, calendarModelName?, calendarModelDescription?, defaultDatePart?, defaultStartTime?, defaultEndTime?, cardinality?, sortOrder(int32), dataPermissions?, defaultCalendarName?, periodDisplayName?, appliedStartDate, appliedEndDate?, weekNumber?, weekDisplayName?, dayOfWeek?
- **Calendars**: calendarID(int32), calendarModelID(int32), calendarName?, startDate, endDate
- **StaffCovers**: coverID(int32), coverDate(date-time), coverStart?, coverEnd?, duration?, periodName?, coverType?, coverReasonCode?, coverReasonDescription?, coveredActivity?, coveredEmployeeID(int32), coveredStaffCode?, coveredStaffName?, coveringEmployeeID?, coveringStaffCode?, coveringStaffName?, published?, specialInstructions?, staffAbsenceType?, coverStatus?
- **StaffAbsences**: staffAbsenceID(int32), employeeID(int32), staffAbsenceCodeDescription?, ~~staffAbsencePayDecisionTypeDescription~~, staffAbsenceTypeDescription?, ~~notes~~, duration?, ~~notifyToPayroll~~, isPersonal?, startDate, endDate?, localCode?, dfeCode?, ~~illnessCategoryDescription, illnessCategoryName~~, startTime?, endTime?, status?, sortOrder?, hoursLost?, ~~returnToWorkAssessmentDate~~, isAnnualLeave?, ~~isIndustrialInjury, isSSPExclusionAdvised, authorisedPayRate, payrollAbsenceCategory~~

## Attendance

- **Attendances**: attendanceID(int32), studentID(int32), mark?, recordedBy(int32), recordedOn(date-time), minute(int32), calendarID(int32), locationID?, collectionID(int32), calendarName?, calendarModelID(int32), calendarStartDate(date-time), calendarEndDate(date-time), attendanceComment?, attendanceCommentInstant?, markMeaningName?, markMeaningDescription?, exportMark?, markSubcode?, dfeMark?, natureOfActivity?
- **AttendanceSessions**: studentID(int32), year?, lea?, leaDescription?, schoolName?, establishmentNumber?, possible?, attended?, authorised?, unauthorised?, attendanceStartDate?, attendanceMarks?
- **AttendanceMarkSubcodes**: markMarkMeaningID(int32), markSubCodeID(int32), markSubCode?, markSubCodeDescription?, isDefault?, startDate, endDate?
- **StudentAttendanceByWeek**: studentID(int32), startDate, endDate, weekLabel?, monAM? monPM? tueAM? tuePM? wedAM? wedPM? thuAM? thuPM? friAM? friPM? satAM? satPM?

## Assessment

- **AssessmentMarksheets**: marksheetID(int32), templateID(int32), collectionID(int32), marksheetName?, completionStatus?, completed?, visible?, createdDate, createdBy?, lastModifiedDate?, completePercentage(int32), templateName?
- **AssessmentResults**: resultID(int32), assessmentCollectionID?, studentID(int32), assessmentColumnID(int32), marksheetID?, result?, resultDate(date-time), enteredDate(date-time), enteredBy?, notes?, gradeValue(double?), gradeDescription?, assessmentCollectionNameAssessmentColumnName?, assessmentCollectionNameColumnHeading?, assessmentColumnTypeID(int32), gradeSet_Forecolour?, gradeSet_BackgroundColour?, markSet_* (colours and min/max), backgroundColour?, foreColour?, gradeImage?, isGrade?, isMarkSet?, subjectClassTeacherName?, subjectClassName?, subjectClassTeacherList?, templateSubjectID?, templateSubjectName?, templateSubjectClassName?, templateSubjectClassNameTeacher?
- **AssessmentGradeSets**: gradeSetID(int32), gradesetName?, description?, createdDate, lastModifiedDate?
- **AssessmentGradeSetGrades**: gradeSetVersionID(int32), gradeSetGradeID(int32), grade?, description?, value(double?), sortOrder(int32), gradeImage?
- **AssessmentComments**: commentID(int32), commentTitle?, commentText?, createdDate, modifiedDate?, createdBy?, isActive?, isPersonalComment?
- **AssessmentTemplates**: templateID(int32), templateName?, description?, createdDate, createdBy?, lastModifiedDate?, numberOfColumns?, numberOfMarksheets?, numberOfCompletedMarksheets?, numberOfIncompleteMarksheets?

## Behaviour

- **BehaviourEventRecords**: studentID(int32), eventID(int32), ownerID(int32), classID?, locationID?, witness?, witnessID?, eventDate(date-time), adjustment(int32), comment?, processed, subject?, subjectID?, department?, departmentID?, actioned(int32), eventRecordID(int32), dayOfWeek?, timetableDay?, weekDisplayName?, weekNumber?, reviewCompleted?, reviewDate?, reviewedBy?, reviewNotes?, periodDisplayName?, ~~internalComment~~, instant(date-time), loggedBy?, createdBy?, owner?
- **BehaviourEvents**: eventID(int32), eventName?, commentsRequired, adminUseOnly?, eventDescription?, attendanceMark?, attendancePeriod?, protected, eventTypeID?, startDate, endDate?, excludeFromReportTotals?, outcomeRequired?, eventGroupID?, detentionTypeId?
- **BehaviourEventTypes**: eventTypeID(int32), eventTypeName?, eventTypeDescription?, startDate, endDate?
- **BehaviourEventCategories** (as returned by BGA's school on 4 Dec 2026): eventID(int32), eventCategoryStartDate(date-time), eventCategoryEndDate?, categoryName? (Positive, Negative or Neutral), categoryDescription?
- **BehaviourEventGroups** (as returned by BGA's school on 4 Dec 2026): eventGroupID(int32), eventGroupName?, eventGroupDescription?
- **StudentEventRecordTotals**: studentID(int32), numberOfPositiveEvents?, numberOfNegativeEvents?, numberOfNeutralEvents?
- **StudentDetentions**: detentionID(int32), studentID(int32), detentionTypeDescription?, detentionTypeName?, priority(int32), detentionStartDate?, detentionEndDate?, detentionPeriodName?, employeeID?, locationID?, mark?, minute(int32), isDetentionScheduled?, isAuthorised?, isEscalated?, periodDisplayName?, eventRecordID?, detentionSource?, modifiedByName?

## Custom fields

- **UserDefinedFields**: userDefinedFieldInstanceID(int32), entityType?, userDefinedFieldArea?, userDefinedFieldTypeName?, userDefinedFieldTypeDescription?, userDefinedFieldType?
- **UserDefinedFieldsData**: entityType?, entityID(int32), userDefinedFieldArea?, userDefinedFieldTypeName?, userDefinedFieldTypeDescription?, userDefinedFieldType?, userDefinedFieldValue?, instant(date-time), modifiedBy(int32). Values are stored only for field names on the allow-list (`UDF_ALLOWED_FIELDS`), because custom fields can hold medical or SEN notes.
