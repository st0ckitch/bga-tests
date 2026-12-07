/**
 * Numbers for the Overview page. Everything goes through the data layer, so the user's scope applies
 * exactly as it does in the assistant (spec sections 5 and 6). Each tile links to the question that
 * gives the detail, so the dashboard and the chat always agree.
 */
import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import type { ScopeInfo } from "@/lib/auth/scope";
import {
  arr,
  getAbsenceLimit,
  getAttendance,
  getBehaviour,
  getCover,
  getLateStudents,
  getMissingRegisters,
  NoAccessError,
  query,
  registersThin,
  registerSummary,
  share,
  type AbsenceLimitRow,
  type MissingRegisterRow,
} from "@/lib/data";
import { lastDays, previousWeek, schoolYear, thisMonth, thisWeek } from "@/lib/ui/dates";

export type Tone = "good" | "warn" | "bad" | "neutral";

export interface Tile {
  key: string;
  label: string;
  /** Formatted value, or null when there is nothing to show (the note says why). */
  value: string | null;
  /** One line under the value: the period, a comparison, or why there is no value. */
  note: string;
  tone: Tone;
  /** The question that gives the detail in the assistant. */
  ask: string;
}

export interface Overview {
  today: string;
  tiles: Tile[];
  /** Attendance % by week this school year. */
  weekly: { week: string; attendancePct: number | null }[];
  /** This school year so far, when registers are thin (D60): attendance covers only marked lessons. */
  registersYear: { lessons: number; withRegister: number; pct: number } | null;
  /** Attendance % this month by year group (whole school) or by class (everyone else). */
  breakdown: { by: "year group" | "class"; rows: { label: string; attendancePct: number | null; lessons: number }[] };
  overLimit: AbsenceLimitRow[];
  missingRegisters: MissingRegisterRow[];
  counts: { students: number; staff: number | null; classes: number };
}

/** Runs one lookup; "no access" and failures become null so one tile never breaks the page. */
async function safe<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof NoAccessError)) console.error(`[overview] ${what} failed`, e);
    return null;
  }
}

const pct = (v: number | null | undefined) => (v === null || v === undefined ? null : `${v.toFixed(1)}%`);

export async function overview(db: Db, info: ScopeInfo, today: string): Promise<Overview> {
  const { scope } = info;
  const whole = !!scope.all;
  const week = thisWeek(today);
  const prevWeek = previousWeek(today);
  const month = thisMonth(today);
  const sevenDays = lastDays(today, 7);
  const todayOnly = { from: today, to: today };

  const [attWeek, attPrev, lates, missing, behaviour, limit, coverToday, coverWeek, weekly, breakdown, counts, regWeek, regYear] = await Promise.all([
    safe("attendance this week", () => getAttendance(db, scope, { range: week, groupBy: "total" })),
    safe("attendance last week", () => getAttendance(db, scope, { range: prevWeek, groupBy: "total" })),
    safe("late students", () => getLateStudents(db, scope, { range: month, minLates: 3 })),
    safe("missing registers", () => getMissingRegisters(db, scope, { range: sevenDays, today })),
    safe("behaviour", () => getBehaviour(db, scope, { range: month, groupBy: "total" })),
    safe("absence limit", () => getAbsenceLimit(db, scope, { range: month })),
    safe("cover today", () => getCover(db, scope, { range: todayOnly })),
    safe("cover this week", () => getCover(db, scope, { range: week })),
    safe("attendance by week", () => getAttendance(db, scope, { range: schoolYear(today), groupBy: "week" })),
    safe("attendance breakdown", () => getAttendance(db, scope, { range: month, groupBy: whole ? "year_group" : "class" })),
    safe("counts", () => rollCounts(db, info)),
    safe("registers this week", () => registerSummary(db, scope, { range: week, today })),
    safe("registers this year", () => registerSummary(db, scope, { range: schoolYear(today), today })),
  ]);

  const tiles: Tile[] = [];

  const w = attWeek?.rows[0];
  const p = attPrev?.rows[0];
  const wp = w?.attendancePct ?? null;
  // Registers missing for most lessons: the % covers only the marked ones, so say that instead of a trend.
  const thinWeek = !!regWeek && regWeek.lessons > 0 && registersThin({ ...regWeek, sessionMarks: null, sessionsExpected: null });
  tiles.push({
    key: "attendance",
    label: "Attendance this week",
    value: w && w.lessons > 0 ? pct(wp) : null,
    note: !attWeek
      ? "No access"
      : !w || w.lessons === 0
        ? "No lessons recorded yet this week"
        : thinWeek
          ? `Only ${share(regWeek!.withRegister, regWeek!.lessons)}% of lessons so far have a register`
          : p && p.attendancePct !== null
            ? `${p.attendancePct <= (wp ?? 0) ? "Up from" : "Down from"} ${pct(p.attendancePct)} last week`
            : `${w.lessons.toLocaleString("en-GB")} lesson marks`,
    tone: wp === null || thinWeek ? "neutral" : wp >= 95 ? "good" : wp >= 90 ? "neutral" : wp >= 85 ? "warn" : "bad",
    ask: whole ? "Whole-school attendance by year group this week" : "Show attendance for my classes this week",
  });

  tiles.push({
    key: "lates",
    label: "Late 3 or more times",
    value: lates ? String(lates.rows.length) : null,
    note: lates ? "Students, this month" : "No access",
    tone: !lates ? "neutral" : lates.rows.length === 0 ? "good" : "warn",
    ask: "Who was late 3 or more times this month?",
  });

  tiles.push({
    key: "registers",
    label: "Lessons without a register",
    value: missing ? String(missing.rows.length) : null,
    note: missing ? "Last 7 days, up to today" : "No access",
    tone: !missing ? "neutral" : missing.rows.length === 0 ? "good" : "warn",
    ask: "Which lessons in the last 7 days have no register?",
  });

  const b = behaviour?.rows[0];
  tiles.push({
    key: "behaviour",
    label: "Negative behaviour events",
    value: b ? String(b.negative) : behaviour ? "0" : null,
    note: !behaviour ? "No access" : `${b?.positive ?? 0} positive, this month`,
    tone: "neutral",
    ask: whole ? "Behaviour by year group this month" : "Behaviour by class this month",
  });

  const over = limit?.rows.filter((r) => r.status === "over") ?? [];
  const close = limit?.rows.filter((r) => r.status === "close") ?? [];
  tiles.push({
    key: "limit",
    label: "Over the 30% absence limit",
    value: limit ? String(over.length) : null,
    note: !limit ? "No access" : `${close.length} close to it, this month`,
    tone: !limit ? "neutral" : over.length ? "bad" : close.length ? "warn" : "good",
    ask: "Which students are over the 30% absence limit this month?",
  });

  tiles.push({
    key: "cover",
    label: "Cover lessons today",
    value: coverToday ? String(coverToday.rows.length) : null,
    note: !coverToday ? "No access" : coverWeek ? `${coverWeek.rows.length} this week` : "",
    tone: "neutral",
    ask: "Cover lessons this week",
  });

  return {
    today,
    tiles,
    weekly: (weekly?.rows ?? []).filter((r) => r.label).map((r) => ({ week: r.label as string, attendancePct: r.attendancePct })),
    registersYear:
      regYear && regYear.lessons > 0 && registersThin({ ...regYear, sessionMarks: null, sessionsExpected: null })
        ? { lessons: regYear.lessons, withRegister: regYear.withRegister, pct: share(regYear.withRegister, regYear.lessons) }
        : null,
    breakdown: {
      by: whole ? "year group" : "class",
      rows: (breakdown?.rows ?? [])
        .filter((r) => r.lessons > 0)
        .map((r) => ({ label: r.label ?? "Unknown", attendancePct: r.attendancePct, lessons: r.lessons }))
        .sort((a, b) => (b.attendancePct ?? -1) - (a.attendancePct ?? -1)),
    },
    overLimit: over.slice(0, 6),
    missingRegisters: (missing?.rows ?? []).slice(-6).reverse(),
    counts: counts ?? { students: 0, staff: null, classes: info.classes.length },
  };
}

/** On-roll students, current staff and classes the user can see. */
async function rollCounts(db: Db, info: ScopeInfo): Promise<Overview["counts"]> {
  const { scope } = info;
  if (scope.all) {
    const [r] = await query<{ students: number; staff: number; classes: number }>(
      db,
      sql`select (select count(*)::int from school.students where on_roll) as students,
                 (select count(*)::int from school.staff where current) as staff,
                 (select count(*)::int from school.classes) as classes`,
    );
    return r;
  }
  const [r] = await query<{ students: number }>(
    db,
    sql`select count(*)::int as students from school.students s
        where s.on_roll and (s.id = any(${arr(scope.studentIds)})
          or exists (select 1 from school.class_students cs where cs.student_id = s.id and cs.class_id = any(${arr(scope.classIds)})))`,
  );
  return { students: r.students, staff: null, classes: info.classes.length };
}
