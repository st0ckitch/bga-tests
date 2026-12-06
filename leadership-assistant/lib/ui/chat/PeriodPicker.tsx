"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, describeDays, FIRST_SCHOOL_YEAR, periodLabel, schoolYearOf, schoolYears, weekOf, weeksOf, type Period } from "@/lib/ai/period";
import type { Coverage } from "@/lib/data/coverage";
import { covers } from "@/lib/data/coverage";
import { IconCalendar, IconCheck, IconChevronDown } from "../icons";

type Tab = "week" | "range" | "year";

const TABS: { key: Tab; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "range", label: "Date range" },
  { key: "year", label: "School year" },
];

const fmt = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "Lesson registers from 1 Sep 2026; AM/PM registration from 8 Sep 2025" */
function coverageNote(c: Coverage): string {
  const parts = [c.lesson ? `lesson registers from ${describeDays(c.lesson.from, c.lesson.from)}` : "", c.session ? `AM/PM registration from ${describeDays(c.session.from, c.session.from)}` : ""].filter(Boolean);
  return parts.length ? `Attendance in the copy: ${parts.join("; ")}.` : "The copy has no attendance data yet.";
}

function hasData(c: Coverage | null, p: Period): boolean | null {
  if (!c) return null;
  return covers(c.lesson, p.from, p.to) || covers(c.session, p.from, p.to) || covers(c.behaviour, p.from, p.to) || covers(c.cover, p.from, p.to);
}

/**
 * The period a chat is about (DECISIONS.md D58): quick picks, one school week, a date range or a
 * whole school year from 2022/23. Opens above the question box; shows which periods the copy has
 * data for.
 */
export function PeriodPicker({ value, onChange, today, disabled }: { value: Period; onChange: (p: Period) => void; today: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>(value.kind);
  const [weekYear, setWeekYear] = useState(schoolYearOf(value.kind === "week" ? value.from : today));
  const [from, setFrom] = useState(value.kind === "range" ? value.from : "");
  const [to, setTo] = useState(value.kind === "range" ? value.to : "");
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setTab(value.kind);
    setWeekYear(schoolYearOf(value.kind === "week" ? value.from : today));
    if (value.kind === "range") {
      setFrom(value.from);
      setTo(value.to);
    }
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, value, today]);

  useEffect(() => {
    if (!open || coverage) return;
    fetch("/api/coverage", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => c && setCoverage(c))
      .catch(() => {});
  }, [open, coverage]);

  const pick = (p: Period) => {
    onChange(p);
    setOpen(false);
  };

  const years = schoolYears(today);
  const thisWeek = weekOf(today);
  const lastWeek: Period = { kind: "week", from: addDays(thisWeek.from, -7), to: addDays(thisWeek.to, -7) };
  const quick: { label: string; period: Period }[] = [
    { label: "This week", period: thisWeek },
    { label: "Last week", period: lastWeek },
    { label: "This school year", period: years[0].period },
  ];
  const minDay = `${FIRST_SCHOOL_YEAR}-09-01`;
  const maxDay = `${years[0].year + 1}-08-31`;
  const rangeOk = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to && from >= minDay && to <= maxDay;
  const same = (p: Period) => p.kind === value.kind && p.from === value.from && p.to === value.to;
  const dataTone = hasData(coverage, value);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="The period this chat is about"
        className="flex h-8 max-w-[260px] items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[12.5px] text-ink transition hover:border-navy-300 disabled:opacity-60"
      >
        <IconCalendar size={14} className="shrink-0 text-navy-700" />
        <span className="truncate">{periodLabel(value, today)}</span>
        {dataTone === false && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" title="The copy has no data for this period" aria-label="No data for this period" />}
        <IconChevronDown size={13} className="shrink-0 text-muted" />
      </button>

      {open && (
        <div role="dialog" aria-label="Choose the period" className="absolute bottom-full left-0 z-30 mb-2 w-[min(360px,calc(100vw-3.75rem))] animate-fade-up rounded-xl border border-line bg-white p-3 text-[13px] shadow-pop">
          <p className="mb-2 text-xs text-muted">Answers in this chat are about the selected period unless a question says otherwise.</p>
          <div className="flex flex-wrap gap-1.5">
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => pick(q.period)}
                className={`rounded-full border px-2.5 py-1 text-xs transition ${same(q.period) ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-white text-ink hover:border-navy-300"}`}
              >
                {q.label}
              </button>
            ))}
          </div>

          <div role="tablist" className="mt-3 flex gap-1 rounded-lg bg-surface p-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                type="button"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition ${tab === t.key ? "bg-white text-ink shadow-card" : "text-muted hover:text-ink"}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "year" && (
            <ul className="mt-2 max-h-56 space-y-0.5 overflow-y-auto" aria-label="School years">
              {years.map((y) => {
                const data = hasData(coverage, y.period);
                return (
                  <li key={y.year}>
                    <button type="button" onClick={() => pick(y.period)} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition hover:bg-surface ${same(y.period) ? "bg-navy-50 text-navy-900" : "text-ink"}`}>
                      <span className="font-medium">{y.label}</span>
                      <span className="text-xs text-muted">{y.current ? "current" : describeDays(y.period.from, y.period.to)}</span>
                      {data === false && <span className="ml-auto text-[11px] text-amber-700">no data in the copy</span>}
                      {same(y.period) && <IconCheck size={14} className={data === false ? "" : "ml-auto"} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {tab === "week" && (
            <div className="mt-2">
              <label className="flex items-center gap-2 text-xs text-muted">
                School year
                <select value={weekYear} onChange={(e) => setWeekYear(Number(e.target.value))} className="rounded-md border border-line bg-white px-2 py-1 text-xs text-ink">
                  {years.map((y) => (
                    <option key={y.year} value={y.year}>
                      {y.label}
                    </option>
                  ))}
                </select>
              </label>
              <ul className="mt-2 max-h-52 space-y-0.5 overflow-y-auto" aria-label="Weeks">
                {weeksOf(weekYear, today).map((w) => {
                  const data = hasData(coverage, w);
                  return (
                    <li key={w.from}>
                      <button type="button" onClick={() => pick(w)} className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left transition hover:bg-surface ${same(w) ? "bg-navy-50 text-navy-900" : "text-ink"}`}>
                        <span>
                          Mon {fmt(w.from)} to Sun {fmt(w.to)}
                        </span>
                        {w.from === thisWeek.from && <span className="text-[11px] text-muted">this week</span>}
                        {data === false && <span className="ml-auto text-[11px] text-amber-700">no data</span>}
                        {same(w) && <IconCheck size={14} className={data === false ? "" : "ml-auto"} />}
                      </button>
                    </li>
                  );
                })}
                {!weeksOf(weekYear, today).length && <li className="px-2 py-1 text-xs text-muted">This school year has not started yet.</li>}
              </ul>
            </div>
          )}

          {tab === "range" && (
            <form
              className="mt-2 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (rangeOk) pick({ kind: "range", from, to });
              }}
            >
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-muted">
                  From
                  <input type="date" value={from} min={minDay} max={maxDay} onChange={(e) => setFrom(e.target.value)} className="mt-0.5 block w-full rounded-md border border-line bg-white px-2 py-1 text-[13px] text-ink" />
                </label>
                <label className="text-xs text-muted">
                  To
                  <input type="date" value={to} min={from || minDay} max={maxDay} onChange={(e) => setTo(e.target.value)} className="mt-0.5 block w-full rounded-md border border-line bg-white px-2 py-1 text-[13px] text-ink" />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted">From 1 Sep {FIRST_SCHOOL_YEAR} to the end of this school year.</span>
                <button type="submit" disabled={!rangeOk} className="rounded-md bg-navy-900 px-3 py-1 text-xs font-medium text-white transition hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-40">
                  Use this range
                </button>
              </div>
            </form>
          )}

          <p className="mt-3 border-t border-line pt-2 text-[11px] leading-snug text-muted">{coverage ? coverageNote(coverage) : "Checking which dates the copy holds…"}</p>
        </div>
      )}
    </div>
  );
}
