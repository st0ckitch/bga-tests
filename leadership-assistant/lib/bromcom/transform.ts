/**
 * Rebuild the data model (schema "school") from the raw Bromcom tables using lib/bromcom/mapping.ts.
 * Each mapped target table is replaced in one transaction, so readers never see a half-built table.
 */
import { desc, getTableName, is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import * as model from "@/db/school";
import { syncRuns } from "@/db/schema";
import { findEntity } from "./entities";
import { MAPPINGS, type TableMapping } from "./mapping";

export interface TransformResult {
  target: string;
  status: "built" | "not_mapped" | "failed";
  rows: number;
  error?: string;
}

const MODEL_TABLES: PgTable[] = (Object.values(model) as unknown[]).filter((v): v is PgTable => is(v, PgTable));

export function modelTable(name: string): PgTable | undefined {
  return MODEL_TABLES.find((t) => getTableName(t) === name);
}

export function modelTableNames(): string[] {
  return MODEL_TABLES.map((t) => getTableName(t));
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_ ]*$/;

/** SQL for one mapped column: an expression ("sql:...") or a Bromcom column read as text, cast to the target type. */
export function columnExpr(source: string, sqlType: string): string {
  const expr = source.startsWith("sql:") ? source.slice(4) : (() => {
    if (!IDENT.test(source)) throw new Error(`Invalid Bromcom column name: ${source}`);
    return `nullif(d.data->>'${source}', '')`;
  })();
  return `(${expr})::${sqlType}`;
}

export function buildInsertSql(m: TableMapping): { sql: string; bromcomColumns: string[] } {
  const table = modelTable(m.target);
  if (!table) throw new Error(`Unknown model table ${m.target}`);
  const def = findEntity(m.source);
  if (!def) throw new Error(`Unknown Bromcom entity ${m.source}`);
  const cfg = getTableConfig(table);
  const cols = cfg.columns;
  const unknown = Object.keys(m.columns).filter((c) => !cols.some((col) => col.name === c));
  if (unknown.length) throw new Error(`${m.target} has no column(s) ${unknown.join(", ")}`);
  const missingRequired = cols.filter((c) => c.notNull && !c.hasDefault && !(c.name in m.columns)).map((c) => c.name);
  if (missingRequired.length) throw new Error(`${m.target} mapping is missing required column(s) ${missingRequired.join(", ")}`);

  const targetCols = Object.keys(m.columns);
  const exprs = targetCols.map((c) => columnExpr(m.columns[c], cols.find((col) => col.name === c)!.getSQLType()));
  const where = m.where ? ` where ${m.where.replace(/^sql:/, "")}` : "";
  const order = m.orderBy ? ` order by ${m.orderBy}` : "";
  const text =
    `insert into school.${cfg.name} (${targetCols.map((c) => `"${c}"`).join(", ")}) ` +
    `select ${exprs.join(", ")} from ${getTableName(def.table)} d ${m.join ?? ""}${where}${order} on conflict do nothing`;
  const bromcomColumns = Object.values(m.columns).filter((v) => !v.startsWith("sql:"));
  return { sql: text, bromcomColumns };
}

/** Columns Bromcom actually returned for an entity in its latest successful sync. */
async function knownColumns(db: Db, entity: string): Promise<string[] | null> {
  const [run] = await db
    .select({ columns: syncRuns.columns })
    .from(syncRuns)
    .where(sql`${syncRuns.entity} = ${entity} and ${syncRuns.status} = 'success' and ${syncRuns.columns} is not null and jsonb_array_length(${syncRuns.columns}) > 0`)
    .orderBy(desc(syncRuns.startedAt))
    .limit(1);
  return run?.columns ?? null;
}

export async function transform(db: Db, opts: { mappings?: TableMapping[]; sources?: string[] } = {}): Promise<TransformResult[]> {
  const mappings = opts.mappings ?? MAPPINGS;
  const out: TransformResult[] = [];
  const mappedTargets = new Set(mappings.map((m) => m.target));
  for (const name of modelTableNames()) {
    if (!mappedTargets.has(name)) out.push({ target: name, status: "not_mapped", rows: 0 });
  }
  // A target is rebuilt (with all of its mappings) when any of its sources was synced.
  const touched = new Set(mappings.filter((m) => !opts.sources || opts.sources.includes(m.source)).map((m) => m.target));
  const byTarget = new Map<string, TableMapping[]>();
  for (const m of mappings) {
    if (!touched.has(m.target)) continue;
    byTarget.set(m.target, [...(byTarget.get(m.target) ?? []), m]);
  }
  for (const [target, ms] of byTarget) {
    try {
      const built = ms.map(buildInsertSql);
      for (const [i, b] of built.entries()) {
        const known = await knownColumns(db, ms[i].source);
        const missing = known ? b.bromcomColumns.filter((c) => !known.includes(c)) : [];
        if (missing.length) throw new Error(`Bromcom ${ms[i].source} has no column(s) ${missing.join(", ")}. Real columns: ${known!.join(", ")}`);
      }
      const rows = await db.transaction(async (tx) => {
        await tx.execute(sql.raw(`delete from school.${target}`));
        for (const b of built) await tx.execute(sql.raw(b.sql));
        const [{ n }] = (await tx.execute(sql.raw(`select count(*)::int as n from school.${target}`))) as unknown as { n: number }[];
        return n;
      });
      out.push({ target, status: "built", rows });
    } catch (e) {
      out.push({ target, status: "failed", rows: 0, error: (e as Error).message });
    }
  }
  return out;
}
