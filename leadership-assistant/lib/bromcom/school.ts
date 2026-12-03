/**
 * Switching schools (sandbox 20001 -> BGA 17579) is an env change only, but data from two schools
 * must never mix. Before a sync, and before a tick decides what is due, if the stored data came from
 * another school, everything derived from Bromcom is cleared first: raw tables, the data model, sync
 * history and staff links. With the history gone, the full sync is due at that same tick.
 * Chats and the audit log are kept.
 */
import { getTableName, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { ALL_ENTITIES } from "./entities";
import { modelTableNames } from "./transform";

export async function storedSchoolId(db: Db): Promise<string | null> {
  const rows = (await db.execute(
    sql`select school_id from sync_runs where status = 'success' and school_id <> '' order by started_at desc limit 1`,
  )) as unknown as { school_id: string }[];
  return rows[0]?.school_id ?? null;
}

export async function ensureSchool(db: Db, schoolId: string): Promise<{ wiped: boolean; previous: string | null }> {
  const previous = await storedSchoolId(db);
  if (!previous || previous === schoolId) return { wiped: false, previous };
  const raw = [...new Set(ALL_ENTITIES.map((e) => getTableName(e.table)))];
  const model = modelTableNames().map((t) => `school.${t}`);
  await db.transaction(async (tx) => {
    await tx.execute(sql.raw(`truncate ${[...raw, ...model].join(", ")}`));
    await tx.execute(sql`truncate sync_runs, sync_jobs, bromcom_call_log restart identity`);
    // Staff links and data-derived roles pointed at the old school's people.
    await tx.execute(sql`update app_users set bromcom_staff_id = null`);
    await tx.execute(sql`delete from user_roles where source = 'bromcom'`);
  });
  console.warn(`[sync] school changed from ${previous} to ${schoolId}: cleared all data from the previous school`);
  return { wiped: true, previous };
}
