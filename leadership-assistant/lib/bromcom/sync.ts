/**
 * Sync runner: Bromcom -> raw Postgres tables. Upsert by Bromcom ID, synced_at, one sync_runs row
 * per entity per run, every API call logged to bromcom_call_log.
 */
import { count, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bromcomCallLog, syncRuns } from "@/db/schema";
import type { BromcomClient, BromcomRow, CallLogger } from "./client";
import { entitiesInGroup, type EntityDef, type SyncGroup } from "./entities";
import { columnsOf, detectKeyFields, keyOf, validateKeyFields } from "./keys";

export type SyncMode = "full" | "incremental";

export interface SyncDeps {
  db: Db;
  /** Builds a client whose calls are logged with the given logger. */
  clientFactory: (logger: CallLogger) => BromcomClient;
}

export interface SyncResult {
  entity: string;
  runId: number;
  status: "success" | "failed";
  rowsFetched: number;
  rowsUpserted: number;
  rowsDeleted: number;
  keyFields: string[] | null;
  warning?: string;
  error?: string;
}

const BATCH = 1000;
/** A full sync deletes rows Bromcom no longer returns, unless the count fell this much (likely an access problem). */
const DELETE_GUARD_RATIO = 0.5;
const COUNT_DROP_WARN_RATIO = 0.9;

export async function syncEntity(deps: SyncDeps, def: EntityDef, mode: SyncMode = "full", filter?: string): Promise<SyncResult> {
  const { db } = deps;
  const table = def.table;
  const [run] = await db
    .insert(syncRuns)
    .values({ entity: def.entity, groupName: def.group, mode, status: "running", schoolId: "" })
    .returning({ id: syncRuns.id });
  const runId = run.id;

  const logger: CallLogger = async (e) => {
    console.info(
      `[bromcom] ${e.endpoint} page=${e.page} rows=${e.rows} ${e.durationMs}ms status=${e.status ?? "-"} attempt=${e.attempt}${e.error ? ` error=${e.error}` : ""}`,
    );
    await db.insert(bromcomCallLog).values({ syncRunId: runId, ...e, error: e.error ?? null });
  };
  const client = deps.clientFactory(logger);
  await db.update(syncRuns).set({ schoolId: client.schoolId }).where(eq(syncRuns.id, runId));

  let rowsFetched = 0;
  try {
    const rows: BromcomRow[] = [];
    let pages = 0;
    for await (const page of client.pages(def.entity, { filter })) {
      rows.push(...page.rows);
      pages++;
    }
    rowsFetched = rows.length;
    const columns = columnsOf(rows);

    let keyFields: string[] | null = def.keyFields ?? null;
    if (keyFields) {
      const problem = validateKeyFields(rows, keyFields);
      if (problem) throw new Error(problem);
    } else {
      keyFields = detectKeyFields(rows, def.singular);
      if (!keyFields && rows.length) {
        throw new Error(`Could not detect a unique key for ${def.entity}; set keyFields in the entity registry. Columns: ${columns.join(", ")}`);
      }
    }

    const [{ value: previousCount }] = await db.select({ value: count() }).from(table);

    let rowsUpserted = 0;
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH).map((r) => ({ id: keyOf(r, keyFields!), data: r, syncRunId: runId }));
      await db
        .insert(table)
        .values(batch)
        .onConflictDoUpdate({
          target: table.id,
          set: { data: sql`excluded.data`, syncedAt: sql`now()`, syncRunId: sql`excluded.sync_run_id` },
        });
      rowsUpserted += batch.length;
    }

    const warnings: string[] = [];
    if (previousCount > 0 && rowsFetched < previousCount * COUNT_DROP_WARN_RATIO) {
      warnings.push(
        `Row count fell from ${previousCount} to ${rowsFetched}. If people are missing, check Bromcom's lawful basis setting (Consent hides people without consent).`,
      );
    }

    let rowsDeleted = 0;
    if (mode === "full") {
      const guardTripped = previousCount >= 20 && rowsFetched < previousCount * DELETE_GUARD_RATIO;
      if (guardTripped || (rowsFetched === 0 && previousCount > 0)) {
        warnings.push("Rows not returned by Bromcom were kept (safety guard: too large a drop in one run).");
      } else {
        const deleted = await db.delete(table).where(ne(table.syncRunId, runId)).returning({ id: table.id });
        rowsDeleted = deleted.length;
      }
    }

    const warning = warnings.join(" ") || undefined;
    await db
      .update(syncRuns)
      .set({ status: "success", finishedAt: new Date(), pages, rowsFetched, rowsUpserted, rowsDeleted, keyFields, columns, warning: warning ?? null })
      .where(eq(syncRuns.id, runId));
    return { entity: def.entity, runId, status: "success", rowsFetched, rowsUpserted, rowsDeleted, keyFields, warning };
  } catch (e) {
    const error = (e as Error).message;
    await db.update(syncRuns).set({ status: "failed", finishedAt: new Date(), rowsFetched, error }).where(eq(syncRuns.id, runId));
    return { entity: def.entity, runId, status: "failed", rowsFetched, rowsUpserted: 0, rowsDeleted: 0, keyFields: null, error };
  }
}

/** Sync every entity in a group. One failing entity does not stop the others. */
export async function syncGroup(deps: SyncDeps, group: SyncGroup, mode: SyncMode = "full"): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const def of entitiesInGroup(group)) results.push(await syncEntity(deps, def, mode));
  return results;
}

/** Time of the last successful sync of any entity, for the "Data updated: [time]" header. */
export async function lastSuccessfulSync(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`max(${syncRuns.finishedAt})` })
    .from(syncRuns)
    .where(eq(syncRuns.status, "success"));
  return row?.at ? new Date(row.at) : null;
}
