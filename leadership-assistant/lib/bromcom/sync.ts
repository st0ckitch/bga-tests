/**
 * Sync runner: Bromcom -> raw Postgres tables. Upsert by Bromcom ID, synced_at, one sync_runs row
 * per entity per run, every API call logged to bromcom_call_log.
 */
import { and, count, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bromcomCallLog, syncRuns } from "@/db/schema";
import type { BromcomClient, BromcomRow, CallLogger } from "./client";
import { entitiesInGroup, type EntityDef, type SyncGroup } from "./entities";
import { detectKeyFields, keyOf, validateKeyFields } from "./keys";
import { windowFilter, windowFor } from "./entities/filters";
import { filterColumns, rowAllowed } from "./privacy";

export type SyncMode = "full" | "incremental";

export interface SyncDeps {
  db: Db;
  /** Builds a client whose calls are logged with the given logger. */
  clientFactory: (logger: CallLogger) => BromcomClient;
}

export interface SyncResult {
  entity: string;
  runId: number;
  status: "success" | "failed" | "skipped";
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

export interface SyncOptions {
  /** Clock for date windows (tests). */
  now?: Date;
  mode?: SyncMode;
  /** Start of the window for incremental runs (e.g. 7 days ago). */
  since?: Date;
  /** Explicit entityFilter (overrides the incremental filter). */
  filter?: string;
  /** Read exactly this date window (the history load of a past school year, D58); needs the entity's fullWindow column. */
  window?: { from: string; to: string };
}

/**
 * Decide how an entity is read. Incremental runs need a confirmed date column (incrementalFilter);
 * until then they fall back to a full read or are skipped, per the entity's incrementalFallback.
 */
export type ReadPlan = { mode: SyncMode; filter?: string; window?: { column: string; from: string; to: string } } | { skip: string };

export function planEntityRead(def: EntityDef, opts: SyncOptions): ReadPlan {
  const mode = opts.mode ?? "full";
  if (opts.filter) return { mode, filter: opts.filter };
  if (opts.window) {
    if (!def.fullWindow) return { skip: `${def.entity} has no date column to read a past period by; left as it is` };
    return { mode: "full", filter: windowFilter(def.fullWindow.column, opts.window), window: { column: def.fullWindow.column, ...opts.window } };
  }
  if (mode === "full" && def.fullWindow) {
    const win = windowFor(def.fullWindow, opts.now ?? new Date());
    return { mode, filter: windowFilter(def.fullWindow.column, win), window: { column: def.fullWindow.column, ...win } };
  }
  if (mode === "full") return { mode };
  if (def.incrementalFilter) return { mode, filter: def.incrementalFilter(opts.since ?? new Date(Date.now() - 7 * 86400_000)) };
  if ((def.incrementalFallback ?? "full") === "skip") {
    return { skip: `incremental filter for ${def.entity} not configured yet (needs its date column); covered by the nightly full sync` };
  }
  return planEntityRead(def, { ...opts, mode: "full" });
}

export async function syncEntity(deps: SyncDeps, def: EntityDef, opts: SyncOptions | SyncMode = {}): Promise<SyncResult> {
  const { db } = deps;
  const plan = planEntityRead(def, typeof opts === "string" ? { mode: opts } : opts);
  if ("skip" in plan) {
    return { entity: def.entity, runId: 0, status: "skipped", rowsFetched: 0, rowsUpserted: 0, rowsDeleted: 0, keyFields: null, warning: plan.skip };
  }
  const { mode, filter, window } = "window" in plan ? plan : { ...plan, window: undefined };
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
    // Rows inside the window (or the whole table) before this run, for the delete guard.
    const inWindow = window ? sql`left(${table.data}->>${window.column}, 10) between ${window.from} and ${window.to}` : sql`true`;
    const [{ value: previousCount }] = await db.select({ value: count() }).from(table).where(inWindow);

    const seenColumns = new Set<string>();
    let pages = 0;
    let rowsUpserted = 0;
    let keyFields: string[] | null = def.keyFields ?? null;

    const upsert = async (rows: BromcomRow[]) => {
      for (let i = 0; i < rows.length; i += BATCH) {
        // One row per key in a batch (identical rows share a row-hash key).
        const byId = new Map(rows.slice(i, i + BATCH).map((r) => [keyOf(r, keyFields!), r]));
        const batch = [...byId].map(([id, data]) => ({ id, data, syncRunId: runId }));
        await db
          .insert(table)
          .values(batch)
          .onConflictDoUpdate({ target: table.id, set: { data: sql`excluded.data`, syncedAt: sql`now()`, syncRunId: sql`excluded.sync_run_id` } });
        rowsUpserted += batch.length;
      }
    };

    // Known keys: write each page as it arrives (large tables never sit in memory).
    // Unknown keys: collect everything first to detect a unique key.
    const pending: BromcomRow[] = [];
    for await (const page of client.pages(def.entity, { filter, pageSize: def.pageSize })) {
      const rows: BromcomRow[] = [];
      for (const raw of page.rows) {
        for (const k of Object.keys(raw)) seenColumns.add(k);
        // Sensitive columns and rows are dropped here, before anything is stored (privacy.ts).
        if (rowAllowed(def.entity, raw)) rows.push(filterColumns(def.entity, raw));
      }
      rowsFetched += rows.length;
      pages++;
      if (keyFields) {
        const problem = validateKeyFields(rows, keyFields);
        if (problem) throw new Error(problem);
        await upsert(rows);
      } else {
        pending.push(...rows);
      }
    }
    // Every column Bromcom returned (names only), so the admin page shows the real column list.
    const columns = [...seenColumns];
    if (!keyFields) {
      keyFields = detectKeyFields(pending, def.singular);
      if (!keyFields && pending.length) {
        throw new Error(`Could not detect a unique key for ${def.entity}; set keyFields in the entity registry. Columns: ${columns.join(", ")}`);
      }
      if (keyFields) await upsert(pending);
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
        const deleted = await db.delete(table).where(and(ne(table.syncRunId, runId), inWindow)).returning({ id: table.id });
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
export async function syncGroup(deps: SyncDeps, group: SyncGroup, opts: SyncOptions | SyncMode = {}): Promise<SyncResult[]> {
  return syncEntities(deps, entitiesInGroup(group), opts);
}

export async function syncEntities(deps: SyncDeps, defs: EntityDef[], opts: SyncOptions | SyncMode = {}): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const def of defs) results.push(await syncEntity(deps, def, opts));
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
