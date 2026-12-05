"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ageTone, formatRelativeTbilisi, FRESH_HOURS } from "../format";
import { IconChevronDown, IconClock } from "../icons";

interface Fresh {
  areas: Record<string, string | null>;
  full: string | null;
  now: string;
}

const AREAS: { key: string; label: string; schedule: string }[] = [
  { key: "attendance", label: "Attendance", schedule: "every 30 min in school hours" },
  { key: "behaviour", label: "Behaviour", schedule: "every 2 hours" },
  { key: "cover", label: "Cover", schedule: "hourly in school hours" },
  { key: "assessment", label: "Marks", schedule: "every 2 hours" },
];

const DOT = { fresh: "bg-emerald-500", ageing: "bg-amber-400", stale: "bg-red-500", never: "bg-gray-300" };
const WORD = { fresh: "fresh", ageing: "ageing", stale: "stale", never: "never taken" };

/** "Data as of" in the top bar, with a panel per area. Reloads every minute and after each answer. */
export function FreshnessMenu({ isAdmin }: { isAdmin: boolean }) {
  const [data, setData] = useState<Fresh | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/freshness", { cache: "no-store" });
      if (res.ok) setData(await res.json());
    } catch {
      /* keep the last value */
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    window.addEventListener("bga:turn-done", load);
    return () => {
      clearInterval(id);
      window.removeEventListener("bga:turn-done", load);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const now = data ? new Date(data.now) : new Date();
  const dates = AREAS.map((a) => (data?.areas[a.key] ? new Date(data.areas[a.key] as string) : null));
  const newest = dates.reduce<Date | null>((m, d) => (d && (!m || d > m) ? d : m), null);
  const tone = ageTone(newest, now, FRESH_HOURS.attendance);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-md border border-line bg-white px-2.5 text-xs text-muted transition hover:border-navy-300 hover:text-ink"
        title="When the copy of Bromcom was taken"
      >
        <span className={`h-2 w-2 rounded-full ${DOT[tone]}`} aria-hidden="true" />
        <IconClock size={13} className="hidden sm:block" />
        <span className="hidden sm:inline">Data as of</span>
        <span className="font-medium text-ink">{data ? formatRelativeTbilisi(newest, now) : "…"}</span>
        <IconChevronDown size={13} />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1.5 w-[300px] animate-fade-up rounded-xl border border-line bg-white p-3 text-xs shadow-pop">
          <p className="mb-2 font-semibold text-ink">Copy of Bromcom, Tbilisi time</p>
          <ul className="space-y-1.5">
            {AREAS.map((a, i) => {
              const t = ageTone(dates[i], now, FRESH_HOURS[a.key]);
              return (
                <li key={a.key} className="flex items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[t]}`} aria-hidden="true" />
                  <span className="text-ink">{a.label}</span>
                  <span className="text-muted">({WORD[t]})</span>
                  <span className="ml-auto tabular-nums text-ink">{formatRelativeTbilisi(dates[i], now)}</span>
                </li>
              );
            })}
            <li className="flex items-center gap-2 border-t border-line pt-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[ageTone(data?.full ? new Date(data.full) : null, now, FRESH_HOURS.full, 48)]}`} aria-hidden="true" />
              <span className="text-ink">People, classes, timetable</span>
              <span className="ml-auto tabular-nums text-ink">{formatRelativeTbilisi(data?.full ? new Date(data.full) : null, now)}</span>
            </li>
          </ul>
          <p className="mt-2 leading-relaxed text-muted">
            Attendance is copied {AREAS[0].schedule}; behaviour and marks {AREAS[1].schedule}; cover {AREAS[2].schedule}; people and the timetable nightly. Before
            answering about the last 7 days the assistant refreshes a copy older than 5 minutes.
          </p>
          {isAdmin && (
            <Link href="/admin/sync" className="mt-2 inline-block font-medium text-navy-700 hover:underline" onClick={() => setOpen(false)}>
              Sync status
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
