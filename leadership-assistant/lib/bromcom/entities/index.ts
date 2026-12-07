import { assessmentEntities } from "./assessment";
import { attendanceEntities } from "./attendance";
import { behaviourEntities } from "./behaviour";
import { customEntities } from "./custom";
import { peopleEntities } from "./people";
import { timetableEntities } from "./timetable";
import type { EntityDef, SyncGroup } from "./types";

export type { EntityDef, SyncGroup };

export const SYNC_GROUPS: SyncGroup[] = ["people", "timetable", "attendance", "assessment", "behaviour", "custom"];

/** Every synced entity. Finance, payroll, bank, background checks, safeguarding, medical, contacts and photos are never synced; SEN only as its register, without notes (D62). */
export const ALL_ENTITIES: EntityDef[] = [
  ...peopleEntities,
  ...timetableEntities,
  ...attendanceEntities,
  ...assessmentEntities,
  ...behaviourEntities,
  ...customEntities,
];

export function entitiesInGroup(group: SyncGroup): EntityDef[] {
  return ALL_ENTITIES.filter((e) => e.group === group);
}

export function findEntity(name: string): EntityDef | undefined {
  return ALL_ENTITIES.find((e) => e.entity.toLowerCase() === name.toLowerCase());
}

export function isSyncGroup(v: string): v is SyncGroup {
  return (SYNC_GROUPS as string[]).includes(v);
}
