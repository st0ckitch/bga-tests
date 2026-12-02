/** Assessment. Sync: every 2 hours (results changed in the last 14 days, by entered date); nightly full. */
import * as s from "@/db/schema";
import { ROW_HASH } from "../keys";
import { sinceDate } from "./filters";
import type { EntityDef } from "./types";

const g = "assessment" as const;

export const assessmentEntities: EntityDef[] = [
  { entity: "AssessmentMarksheets", group: g, table: s.bromcomAssessmentMarksheets, singular: "AssessmentMarksheet", keyFields: ["marksheetID"] },
  { entity: "AssessmentResults", group: g, table: s.bromcomAssessmentResults, singular: "AssessmentResult", keyFields: ["resultID"], incrementalFilter: sinceDate("enteredDate"), pageSize: 10000 },
  { entity: "AssessmentGradeSets", group: g, table: s.bromcomAssessmentGradeSets, singular: "AssessmentGradeSet", keyFields: ["gradeSetID"] },
  { entity: "AssessmentGradeSetGrades", group: g, table: s.bromcomAssessmentGradeSetGrades, singular: "AssessmentGradeSetGrade", keyFields: ["gradeSetGradeID"] },
  { entity: "AssessmentComments", group: g, table: s.bromcomAssessmentComments, singular: "AssessmentComment", keyFields: ["commentID"] },
  { entity: "AssessmentTemplates", group: g, table: s.bromcomAssessmentTemplates, singular: "AssessmentTemplate", keyFields: ["templateID"] },
  // Not in the spec's list; link results to their column, grade set, result set (semester) and lock date (D31).
  { entity: "AssessmentGradeSetVersions", group: g, table: s.bromcomAssessmentGradeSetVersions, singular: "AssessmentGradeSetVersion", keyFields: ["gradeSetVersionID"] },
  { entity: "AssessmentAssessmentColumns", group: g, table: s.bromcomAssessmentAssessmentColumns, singular: "AssessmentAssessmentColumn", keyFields: ["assessmentColumnID"] },
  { entity: "AssessmentTemplateColumns", group: g, table: s.bromcomAssessmentTemplateColumns, singular: "AssessmentTemplateColumn", keyFields: [ROW_HASH] },
  { entity: "AssessmentAssessmentCollections", group: g, table: s.bromcomAssessmentAssessmentCollections, singular: "AssessmentAssessmentCollection", keyFields: ["assessmentCollectionID"] },
];
