/** Custom fields. Sync: nightly. Values only for allow-listed fields (privacy.ts, UDF_ALLOWED_FIELDS). */
import * as s from "@/db/schema";
import { ROW_HASH } from "../keys";
import type { EntityDef } from "./types";

const g = "custom" as const;

export const customEntities: EntityDef[] = [
  { entity: "UserDefinedFields", group: g, table: s.bromcomUserDefinedFields, singular: "UserDefinedField", keyFields: ["userDefinedFieldInstanceID"] },
  { entity: "UserDefinedFieldsData", group: g, table: s.bromcomUserDefinedFieldsData, singular: "UserDefinedFieldsData", keyFields: [ROW_HASH] },
];
