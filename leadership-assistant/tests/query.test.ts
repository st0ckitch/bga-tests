/** run_query security: scoped views only, one SELECT, read-only, no scope tampering. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { checkSelect } from "@/lib/ai/sqlguard";
import { BadInputError, FULL_SCOPE, type Scope } from "@/lib/data";
import { runQuery } from "@/lib/data/query";
import { hasTestDb } from "./helpers/db";
import { fixtureDb } from "./helpers/fixtureDb";

const DAVID: Scope = { classIds: ["1002"], studentIds: [], staffIds: ["502"] };

describe("sql guard", () => {
  it.each([
    "select * from students",
    "SELECT count(*) FROM attendance_marks WHERE mark = 'late';",
    "with x as (select * from students) select * from x",
    "select 'drop table x; delete' as text_with_keywords",
    "select grade_set_id from results -- delete everything",
  ])("accepts %s", (q) => expect(checkSelect(q).ok).toBe(true));

  it.each([
    ["", /empty/],
    ["delete from students", /Only SELECT/],
    ["select 1; drop table students", /one statement/],
    ["select * into t from students", /into/],
    ["with d as (delete from students returning *) select * from d", /delete/],
    ["select set_config('x', 'y', true)", /set_config/],
    ["select pg_sleep(10)", /pg_sleep/],
    ["select * from school.students", /scoped views/],
    ["select * from public.app_users", /scoped views/],
    ["select $$x$$", /dollar/],
    ["select 'unclosed", /Unclosed/],
    ["select * from students for update", /update/],
  ])("rejects %s", (q, why) => {
    const r = checkSelect(q);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(why);
  });
});

describe.skipIf(!hasTestDb)("run_query on the database", () => {
  let db: Db;
  beforeAll(async () => {
    db = await fixtureDb();
  });
  afterAll(async () => {
    await db?.$client.end();
  });

  it("answers a normal question with the user's scope", async () => {
    const all = await runQuery(db, FULL_SCOPE, "select count(*)::int as n from attendance_marks where mark = 'late'");
    expect(all.rows).toEqual([{ n: 4 }]);
    const david = await runQuery(db, DAVID, "select count(*)::int as n from attendance_marks");
    expect(david.rows).toEqual([{ n: 4 }]); // only 8 Blue English marks
    const students = await runQuery(db, DAVID, "select full_name from students order by 1");
    expect(students.rows.map((r) => r.full_name)).toEqual(["Giorgi Kapanadze", "Nino Beridze"]);
  });

  it("never returns another teacher's class, however it is asked", async () => {
    for (const q of [
      "select * from attendance_marks where class_id = '1001'",
      "select * from results",
      "select * from behaviour_events",
      "select s.* from students s where s.full_name ilike '%Lomidze%'",
      "select * from lessons where staff_id = '501'",
      "select * from staff_absences",
      "select * from student_sen where student_id = '104'",
      "select * from student_addresses",
    ]) {
      expect((await runQuery(db, DAVID, q)).rows, q).toEqual([]);
    }
  });

  it("SEN follows the student's scope; addresses need whole-school access (D62)", async () => {
    const EKA: Scope = { classIds: ["1003"], studentIds: [], staffIds: ["503"] };
    const TUTOR_8A: Scope = { classIds: [], studentIds: ["101", "102"], staffIds: [] };
    const ids = async (scope: Scope, q: string) => (await runQuery(db, scope, q)).rows.map((r) => String(r.student_id));
    expect(await ids(FULL_SCOPE, "select student_id from student_sen order by 1")).toEqual(["102", "104"]);
    expect(await ids(DAVID, "select student_id from student_sen order by 1")).toEqual(["102"]);
    expect(await ids(DAVID, "select student_id from student_sen_needs order by 1")).toEqual(["102"]);
    expect(await ids(EKA, "select student_id from student_sen order by 1")).toEqual(["104"]);
    expect(await ids(TUTOR_8A, "select student_id from student_sen_needs order by 1")).toEqual(["102"]);
    expect(await ids(FULL_SCOPE, "select student_id from student_addresses order by 1")).toEqual(["101", "102", "103", "104"]);
    for (const scope of [DAVID, EKA, TUTOR_8A]) {
      expect(await ids(scope, "select student_id from student_addresses")).toEqual([]);
      expect((await runQuery(db, scope, "select count(*)::int as n from student_addresses")).rows).toEqual([{ n: 0 }]);
    }
    const areas = await runQuery(db, FULL_SCOPE, "select building, count(*)::int as n from student_addresses group by 1 order by 2 desc, 1");
    expect(areas.rows).toEqual([{ building: "Vake", n: 3 }, { building: null, n: 1 }]);
  });

  it("students carry gender, house, year and month of birth and age", async () => {
    const r = await runQuery(db, FULL_SCOPE, "select gender, house, birth_month, age_years from students where id = '101'");
    const now = new Date();
    const age = now.getUTCFullYear() - 2013 - (now.getUTCMonth() + 1 < 4 ? 1 : 0);
    expect(r.rows).toEqual([{ gender: "female", house: "Rustaveli", birth_month: "2013-04", age_years: age }]);
    expect((await runQuery(db, DAVID, "select count(*)::int as n from students where house is not null")).rows).toEqual([{ n: 2 }]);
  });

  it("cannot read the underlying tables or app tables", async () => {
    for (const q of ['select * from "school".students', "select * from school .students", "select * from app_users", "select * from bromcom_students", "select * from session_scope", "select * from bromcom_sen_student_needs", "select * from school.student_addresses"]) {
      await expect(runQuery(db, DAVID, q), q).rejects.toBeInstanceOf(BadInputError);
    }
  });

  it("cannot widen its own scope", async () => {
    await expect(runQuery(db, DAVID, "select * from scope_ctl.session_scope")).rejects.toBeInstanceOf(BadInputError);
    // Even if a write slipped past the guard, the role has no privilege and the transaction is read only.
    await expect(
      runQuery(db, DAVID, "select * from attendance_marks where exists (select set_config('search_path', 'school', true))"),
    ).rejects.toBeInstanceOf(BadInputError);
  });

  it("leaves no scope row behind and is limited in rows and time", async () => {
    const r = await runQuery(db, FULL_SCOPE, "select * from generate_series(1, 500) g", { limit: 10 });
    expect(r.rows).toHaveLength(10);
    expect(r.meta.note).toMatch(/first 10 rows/);
    await expect(runQuery(db, FULL_SCOPE, "select count(*) from generate_series(1, 100000000)", { timeoutMs: 200 })).rejects.toThrow(/longer than/);
    const left = (await db.execute(`select count(*)::int as n from scope_ctl.session_scope` as never)) as unknown as { n: number }[];
    expect(left[0].n).toBe(0);
  });
});
