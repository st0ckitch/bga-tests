"use client";

import { useEffect, useRef, useState } from "react";
import { Card } from "../Card";
import { ReportCard } from "../chat/ReportCard";
import { IconSearch, IconX, Spinner } from "../icons";

interface Student {
  id: string;
  name: string;
  detail: string | null;
}

type PeriodChoice = "year" | "30" | "custom";

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const nice = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const FIELD = "h-9 rounded-lg border border-line bg-white px-2.5 text-[13px] text-ink outline-none transition focus:border-navy-400 focus:ring-2 focus:ring-navy-100";

/** The two reports of the Reports page: choose what the report is about, then download it. */
export function ReportsPanel({ today, yearStart, weeks, covers }: { today: string; yearStart: string; weeks: { monday: string; label: string; days: string }[]; covers: string }) {
  return (
    <>
      <StudentBrief today={today} yearStart={yearStart} />
      <WeeklyAttendance weeks={weeks} covers={covers} />
    </>
  );
}

function StudentBrief({ today, yearStart }: { today: string; yearStart: string }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Student[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [student, setStudent] = useState<Student | null>(null);
  const [choice, setChoice] = useState<PeriodChoice>("year");
  const [from, setFrom] = useState(yearStart);
  const [to, setTo] = useState(today);
  const latest = useRef(0);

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

  const range = choice === "year" ? { from: yearStart, to: today } : choice === "30" ? { from: shift(today, -29), to: today } : { from, to };
  const valid = range.from <= range.to && range.to <= today && /^\d{4}-\d{2}-\d{2}$/.test(range.from) && /^\d{4}-\d{2}-\d{2}$/.test(range.to);
  const href = student ? `/api/reports/pdf?${new URLSearchParams({ kind: "student_brief", student: student.id, from: range.from, to: range.to })}` : "";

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
          <label htmlFor="report-student" className="mb-1 block text-xs font-medium text-muted">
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

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="report-period" className="mb-1 block text-xs font-medium text-muted">
            Period
          </label>
          <select id="report-period" value={choice} onChange={(e) => setChoice(e.target.value as PeriodChoice)} className={FIELD}>
            <option value="year">This school year so far</option>
            <option value="30">Last 30 days</option>
            <option value="custom">Choose dates</option>
          </select>
        </div>
        {choice === "custom" && (
          <>
            <div>
              <label htmlFor="report-from" className="mb-1 block text-xs font-medium text-muted">
                From
              </label>
              <input id="report-from" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className={FIELD} />
            </div>
            <div>
              <label htmlFor="report-to" className="mb-1 block text-xs font-medium text-muted">
                To
              </label>
              <input id="report-to" type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className={FIELD} />
            </div>
          </>
        )}
      </div>
      {!valid && <p className="mt-2 text-xs text-red-700">Choose a start date that is not after the end date, and an end date no later than today.</p>}

      {student && valid ? (
        <ReportCard title={`Student brief: ${student.name}`} description={[student.detail, `${nice(range.from)} to ${nice(range.to)}`].filter(Boolean).join(" · ")} href={href} />
      ) : (
        !student && <p className="mt-3 text-xs text-muted">Choose a student to get the download.</p>
      )}
    </Card>
  );
}

function WeeklyAttendance({ weeks, covers }: { weeks: { monday: string; label: string; days: string }[]; covers: string }) {
  // Last week is the usual report: this week is still running.
  const [monday, setMonday] = useState(weeks[1]?.monday ?? weeks[0]?.monday ?? "");
  const week = weeks.find((w) => w.monday === monday);
  return (
    <Card title="Weekly attendance report" subtitle="One school week against the week before: by day, by year group or class, the most absent and late students, the 30% absence limit and registers.">
      <label htmlFor="report-week" className="mb-1 block text-xs font-medium text-muted">
        Week
      </label>
      <select id="report-week" value={monday} onChange={(e) => setMonday(e.target.value)} className={FIELD}>
        {weeks.map((w) => (
          <option key={w.monday} value={w.monday}>
            {w.label === w.days || w.label.startsWith("Week of") ? w.days : `${w.label} (${w.days})`}
          </option>
        ))}
      </select>
      {week && <ReportCard title="Weekly attendance report" description={`Week of ${week.days} · ${covers}`} href={`/api/reports/pdf?${new URLSearchParams({ kind: "weekly_attendance", week: week.monday })}`} />}
    </Card>
  );
}
