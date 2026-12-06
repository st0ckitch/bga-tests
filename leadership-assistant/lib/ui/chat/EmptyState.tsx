"use client";

import { IconAlert, IconBook, IconCalendar, IconClock, IconSpark, IconUsers } from "../icons";

function iconFor(q: string) {
  const s = q.toLowerCase();
  if (/risk|limit|30%/.test(s)) return IconAlert;
  if (/mark|summative|marksheet|sign-off|grade/.test(s)) return IconBook;
  if (/behaviour/.test(s)) return IconSpark;
  if (/teach today|cover|register|lesson|timetable/.test(s)) return IconClock;
  if (/attendance|absent|late|აკლდა/.test(s)) return IconCalendar;
  return IconUsers;
}

/** The first screen of a chat: greeting, what the person can see, and questions to start from. */
export function EmptyState({ greeting, access, suggestions, period, onPick }: { greeting: string; access: string; suggestions: string[]; period: string; onPick: (q: string) => void }) {
  return (
    <div className="pt-10 sm:pt-16">
      <h2 className="text-[26px] font-semibold tracking-tight text-ink">{greeting}</h2>
      <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted">
        Ask about attendance, marks, behaviour, timetables or cover, in English or Georgian. Answers come with a table or chart and say when the data was taken.
      </p>
      <p className="mt-2 text-xs text-muted">
        {access} This chat is about <span className="font-medium text-ink">{period}</span>: change the period under the question box, to a week, a date range or a school year from 2022/23.
      </p>
      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        {suggestions.map((s) => {
          const Icon = iconFor(s);
          return (
            <button
              key={s}
              type="button"
              onClick={() => onPick(s)}
              className="group flex items-start gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-left text-[13.5px] text-ink shadow-card transition hover:border-navy-300 hover:shadow-pop"
            >
              <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-navy-50 text-navy-700 transition group-hover:bg-navy-900 group-hover:text-white">
                <Icon size={15} />
              </span>
              <span className="leading-snug">{s}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
