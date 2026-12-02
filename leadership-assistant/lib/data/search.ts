/** Resolve names to IDs: fuzzy, Georgian or Latin input. Several close matches are all returned so the assistant can ask. */
import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { classInScope, studentInScope } from "./scope";
import { latinVariants } from "./translit";
import { arr, BadInputError, query, result, type DataResult, type Scope } from "./types";

export interface Match {
  id: string;
  name: string;
  detail: string | null;
  score: number;
}

const MIN_SCORE = 0.3;

function prepare(q: string): string[] {
  const variants = latinVariants(q.trim()).filter((v) => v.length >= 2);
  if (!variants.length) throw new BadInputError("Type at least two letters of the name");
  return variants;
}

/** Score: best trigram similarity of any spelling variant against the whole name or a word in it. */
const score = (col: ReturnType<typeof sql>, variants: string[]) =>
  sql`(select max(greatest(similarity(lower(${col}), v), word_similarity(v, lower(${col})))) from unnest(${arr(variants)}) v)`;

function ambiguous(rows: Match[]): string | undefined {
  if (rows.length > 1 && rows[0].score - rows[1].score < 0.15) return "Several close matches: ask which one.";
  return undefined;
}

export async function findStudents(db: Db, scope: Scope, q: string, limit = 5): Promise<DataResult<Match>> {
  const variants = prepare(q);
  const sc = score(sql`s.full_name`, variants);
  const rows = await query<Match>(
    db,
    sql`select * from (
          select s.id, s.full_name as name, concat_ws(' / ', yg.name, tg.name) as detail, ${sc}::float8 as score
          from school.students s left join school.year_groups yg on yg.id = s.year_group_id left join school.tutor_groups tg on tg.id = s.tutor_group_id
          where s.on_roll and ${studentInScope(scope, sql`s.id`)}) x
        where score >= ${MIN_SCORE} order by score desc, name limit ${limit}`,
  );
  let note = ambiguous(rows);
  if (!rows.length && !scope.all) {
    const [{ n }] = await query<{ n: number }>(db, sql`select count(*)::int as n from school.students s where s.on_roll and ${sc} >= ${MIN_SCORE}`);
    if (n > 0) note = "A student with this name exists but is outside your access.";
  }
  return result(rows, { source: ["school.students"], filters: { query: q, searchedAs: variants.join(" | ") }, note });
}

export async function findStaff(db: Db, _scope: Scope, q: string, limit = 5): Promise<DataResult<Match>> {
  // Staff names are not restricted; their absence/cover data is (see timetable.ts).
  const variants = prepare(q);
  const rows = await query<Match>(
    db,
    sql`select * from (select st.id, st.full_name as name, concat_ws(' / ', st.job_title, st.email) as detail, ${score(sql`st.full_name`, variants)}::float8 as score from school.staff st where st.current) x
        where score >= ${MIN_SCORE} order by score desc, name limit ${limit}`,
  );
  return result(rows, { source: ["school.staff"], filters: { query: q, searchedAs: variants.join(" | ") }, note: ambiguous(rows) });
}

export interface ClassMatch extends Match {
  inScope: boolean;
}

/** Class names are not secret; inScope says whether the user may see the class's data. */
export async function findClasses(db: Db, scope: Scope, q: string, limit = 8): Promise<DataResult<ClassMatch>> {
  const words = q.trim().toLowerCase();
  if (words.length < 1) throw new BadInputError("Type part of the class name");
  const variants = [...new Set([words, ...latinVariants(words)])];
  const rows = await query<ClassMatch>(
    db,
    sql`select * from (
          select c.id, c.name, sub.name as detail, ${classInScope(scope, sql`c.id`)} as "inScope",
            greatest(${score(sql`c.name`, variants)}, ${score(sql`concat_ws(' ', c.name, sub.name)`, variants)})::float8 as score
          from school.classes c left join school.subjects sub on sub.id = c.subject_id) x
        where score >= ${MIN_SCORE} order by "inScope" desc, score desc, name limit ${limit}`,
  );
  return result(rows, { source: ["school.classes"], filters: { query: q }, note: ambiguous(rows) });
}
