/** Behaviour. Sync: every 2 hours, full. */
import * as s from "@/db/schema";
import type { EntityDef } from "./types";

const g = "behaviour" as const;

export const behaviourEntities: EntityDef[] = [
  { entity: "BehaviourEventRecords", group: g, table: s.bromcomBehaviourEventRecords, singular: "BehaviourEventRecord", keyFields: ["eventRecordID", "studentID"], pageSize: 10000 }, // one row per student involved in an event
  { entity: "BehaviourEvents", group: g, table: s.bromcomBehaviourEvents, singular: "BehaviourEvent", keyFields: ["eventID"] },
  { entity: "BehaviourEventTypes", group: g, table: s.bromcomBehaviourEventTypes, singular: "BehaviourEventType", keyFields: ["eventTypeID"] },
  { entity: "StudentEventRecordTotals", group: g, table: s.bromcomStudentEventRecordTotals, singular: "StudentEventRecordTotal", keyFields: ["studentID"] },
  { entity: "StudentDetentions", group: g, table: s.bromcomStudentDetentions, singular: "StudentDetention", keyFields: ["detentionID"] },
];
