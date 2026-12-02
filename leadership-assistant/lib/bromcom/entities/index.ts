import { peopleEntities } from "./people";
import type { EntityDef, SyncGroup } from "./types";

export type { EntityDef, SyncGroup };

/** Phase 1 syncs people and structure. Timetable, attendance, assessment, behaviour and custom fields come in phase 2. */
export const ALL_ENTITIES: EntityDef[] = [...peopleEntities];

export function entitiesInGroup(group: SyncGroup): EntityDef[] {
  return ALL_ENTITIES.filter((e) => e.group === group);
}

export function findEntity(name: string): EntityDef | undefined {
  return ALL_ENTITIES.find((e) => e.entity.toLowerCase() === name.toLowerCase());
}

export function isSyncGroup(v: string): v is SyncGroup {
  return ["people", "timetable", "attendance", "assessment", "behaviour", "custom"].includes(v);
}
