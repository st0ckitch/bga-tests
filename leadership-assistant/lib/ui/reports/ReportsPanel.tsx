"use client";

import { useEffect, useRef, useState } from "react";
import { schoolYearLabel, schoolYearOf } from "@/lib/ai/period";
import { attendanceCopy, covers, type Span } from "@/lib/data/coverage";
import type { Choice, ReportPeriods } from "@/lib/reports/periods";
import { Card } from "../Card";
import { ReportCard } from "../chat/ReportCard";
import { IconSearch, IconX, Spinner } from "../icons";

interface Student {
  id: string;
  name: string;
  detail: string | null;
}

type Kind = "week" | "semester" | "year" | "custom";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const nice = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const FIELD = "h-9 rounded-lg border border-line bg-white px-2.5 text-[13px] text-ink outline-none transition focus:border-navy-400 focus:ring-2 focus:ring-navy-100";
const LABEL = "mb-1 block text-xs font-medium text-muted";

interface Props {
  today: string;
  /** School years from 2022/23, with their semesters and weeks. */
  periods: ReportPeriods;
  covers: string;
  /** The dates the copy has lesson registers and AM/PM registration for. */
  lesson: Span | null;
  session: Span | null;
}

const NO_DATA = " (no data in the copy)";

/** The reports of the Reports page: choose what the report is about, then download it. */
export function ReportsPanel(p: Props) {
  return (
    <>
      <StudentBrief {...p} />
      <Attendance {...p} />
    </>
  );
}

/**
 * Period controls shared by both reports: the kind of period, then which one. Weeks are listed one
 * school year at a time, as in the chat's period picker. Returns the chosen dates, or null while
 * custom dates are not a valid period.
 */
function usePeriod(p: Props, kinds: Kind[], start: Kind, idPrefix: string) {
  const { years, semesters, weeks, earliest } = p.periods;
  const thisYear = schoolYearOf(p.today);
  const weeksIn = (y: number) => weeks.filter((w) => w.year === y);
  const [kind, setKind] = useState<Kind>(start);
  const [weekYear, setWeekYear] = useState(thisYear);
  // Last week is the usual weekly report: this week is still running.
  const [week, setWeek] = useState(() => (weeksIn(thisYear)[1] ?? weeksIn(thisYear)[0])?.from ?? "");
  const [semester, setSemester] = useState(semesters[0]?.from ?? "");
  const [year, setYear] = useState(years[0]?.from ?? "");
  const [from, setFrom] = useState(years[0]?.from ?? p.today);
  const [to, setTo] = useState(p.today);

  const list = kind === "week" ? weeksIn(weekYear) : kind === "semester" ? semesters : years;
  const picked = kind === "week" ? week : kind === "semester" ? semester : year;
  const setPicked = kind === "week" ? setWeek : kind === "semester" ? setSemester : setYear;
  const choice: Choice | null = list.find((c) => c.from === picked) ?? null;
  const customOk = DAY.test(from) && DAY.test(to) && from <= to && from <= p.today && from >= earliest;
  const range = kind === "custom" ? (customOk ? { from, to } : null) : choice ? { from: choice.from, to: choice.to } : null;
  const names: Record<Kind, string> = { week: "A week", semester: "A semester", year: "A school year", custom: "Choose dates" };

  const controls = (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${idPrefix}-kind`} className={LABEL}>
            Period
          </label>
          <select id={`${idPrefix}-kind`} value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={FIELD}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {names[k]}
              </option>
            ))}
          </select>
        </div>
        {kind === "week" && (
          <div>
            <label htmlFor={`${idPrefix}-week-year`} className={LABEL}>
              School year
            </label>
            <select
              id={`${idPrefix}-week-year`}
              value={weekYear}
              onChange={(e) => {
                const y = Number(e.target.value);
                setWeekYear(y);
                setWeek(weeksIn(y)[0]?.from ?? "");
              }}
              className={FIELD}
            >
              {years.map((y) => (
                <option key={y.year} value={y.year}>
                  {schoolYearLabel(y.year)}
                  {y.empty ? NO_DATA : ""}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind === "custom" ? (
          <>
            <div>
              <label htmlFor={`${idPrefix}-from`} className={LABEL}>
                From
              </label>
              <input id={`${idPrefix}-from`} type="date" value={from} min={earliest} max={p.today} onChange={(e) => setFrom(e.target.value)} className={FIELD} />
            </div>
            <div>
              <label htmlFor={`${idPrefix}-to`} className={LABEL}>
                To
              </label>
              <input id={`${idPrefix}-to`} type="date" value={to} min={earliest} onChange={(e) => setTo(e.target.value)} className={FIELD} />
            </div>
          </>
        ) : (
          <div>
            <label htmlFor={`${idPrefix}-which`} className={LABEL}>
              {kind === "week" ? "Week" : kind === "semester" ? "Semester" : "School year"}
            </label>
            <select id={`${idPrefix}-which`} value={picked} onChange={(e) => setPicked(e.target.value)} className={FIELD}>
              {list.map((c) => (
                <option key={c.from} value={c.from}>
                  {c.label}
                  {c.empty && kind !== "week" ? NO_DATA : ""}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {kind === "custom" && !customOk && <p className="mt-2 text-xs text-red-700">Choose a start date from {nice(earliest)} on that is not after the end date or after today.</p>}
      {kind === "semester" && <p className="mt-2 text-xs text-muted">Semester 1 is 1 September to 31 December and semester 2 is 1 January to 30 June. For other dates use &ldquo;Choose dates&rdquo;.</p>}
    </>
  );
  return { range, controls, label: kind === "custom" ? null : (choice?.label ?? null) };
}

/**
 * A line under the period about the marks the copy holds for it: none at all (the report will say
 * so), or the AM/PM registration only (the report uses it instead of lesson registers).
 */
function DataNote({ range, p }: { range: { from: string; to: string } | null; p: Props }) {
  if (!range) return null;
  const to = range.to < p.today ? range.to : p.today;
  const copy = attendanceCopy(p, range.from, to);
  if (!copy.has)
    return (
      <p className="mt-2 text-xs text-amber-700">
        The copy of Bromcom has no attendance marks for this period{copy.from && copy.to ? `: it has them from ${nice(copy.from)} to ${nice(copy.to)}` : ""}. You can still download the report; it will have no attendance figures.
      </p>
    );
  if (covers(p.lesson, range.from, to)) return null;
  return (
    <p className="mt-2 text-xs text-muted">
      The copy has no lesson registers for this period{p.lesson ? ` (they start on ${nice(p.lesson.from)})` : ""}, so the report uses the AM/PM registration of each school day. Tutors, heads of section and school leaders see it.
    </p>
  );
}

function StudentBrief(p: Props) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Student[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [student, setStudent] = useState<Student | null>(null);
  const latest = useRef(0);
  const period = usePeriod(p, ["year", "semester", "custom"], "year", "brief");

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setFound([]);
      setNote(null);
      setSearched(false);
      return;
    }
    const mine = ++latest.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/reports/students?q=${encodeURIComponent(text)}`, { cache: "no-store" });
        const body = (await res.json()) as { students?: Student[]; note?: string | null };
        if (mine !== latest.current) return;
        setFound(body.students ?? []);
        setNote(body.note ?? null);
      } catch {
        if (mine === latest.current) setFound([]);
      } finally {
        if (mine === latest.current) {
          setSearching(false);
          setSearched(true);
        }
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  // A brief never runs past today.
  const range = period.range ? { from: period.range.from, to: period.range.to > p.today ? p.today : period.range.to } : null;
  const href = student && range ? `/api/reports/pdf?${new URLSearchParams({ kind: "student_brief", student: student.id, from: range.from, to: range.to })}` : "";

  return (
    <Card title="Student brief" subtitle="One student on one page: attendance, marks, behaviour and the school's rules that apply. For a parent meeting or a pastoral review.">
      {student ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-navy-50 px-2.5 py-1.5 text-[13px]">
            <strong className="font-semibold text-ink">{student.name}</strong>
            {student.detail && <span className="text-muted">{student.detail}</span>}
            <button type="button" onClick={() => setStudent(null)} className="rounded p-0.5 text-muted hover:bg-white hover:text-ink" aria-label="Choose another student">
              <IconX size={13} />
            </button>
          </span>
        </div>
      ) : (
        <div>
          <label htmlFor="report-student" className={LABEL}>
            Student
          </label>
          <div className="relative max-w-md">
            <IconSearch size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
            <input id="report-student" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name, in Latin or Georgian letters" autoComplete="off" className={`${FIELD} w-full pl-8`} />
            {searching && <Spinner size={13} className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted" />}
          </div>
          {found.length > 0 && (
            <ul className="mt-2 max-w-md divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
              {found.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setStudent(s);
                      setQ("");
                    }}
                    className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-[13px] transition hover:bg-navy-50"
                  >
                    <span className="font-medium text-ink">{s.name}</span>
                    <span className="shrink-0 text-xs text-muted">{s.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searched && !searching && found.length === 0 && q.trim().length >= 2 && <p className="mt-2 text-xs text-muted">{note ?? "No student on roll matches this name among the students you can see."}</p>}
        </div>
      )}

      <div className="mt-4">{period.controls}</div>
      <DataNote range={range} p={p} />

      {student && range ? (
        <ReportCard title={`Student brief: ${student.name}`} description={[student.detail, `${nice(range.from)} to ${nice(range.to)}`].filter(Boolean).join(" · ")} href={href} />
      ) : (
        !student && <p className="mt-3 text-xs text-muted">Choose a student to get the download.</p>
      )}
    </Card>
  );
}

function Attendance(p: Props) {
  const period = usePeriod(p, ["week", "semester", "year", "custom"], "week", "attendance");
  const range = period.range;
  const days = range ? (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 + 1 : 0;
  const tooLong = days > 366;
  return (
    <Card title="Attendance report" subtitle="A week, a semester, a school year or any dates: the total, the trend, year groups or classes, the most absent and late students, the 30% absence limit and registers. A week is compared with the week before.">
      {period.controls}
      {tooLong && <p className="mt-2 text-xs text-red-700">An attendance report covers one school year at most. Choose a shorter period.</p>}
      <DataNote range={range} p={p} />
      {range && !tooLong && (
        <ReportCard
          title={days === 7 && period.label ? "Weekly attendance report" : "Attendance report"}
          description={`${period.label ?? `${nice(range.from)} to ${nice(range.to)}`} · ${p.covers}`}
          href={`/api/reports/pdf?${new URLSearchParams({ kind: "attendance", from: range.from, to: range.to })}`}
        />
      )}
    </Card>
  );
}
