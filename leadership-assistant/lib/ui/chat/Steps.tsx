"use client";

import { useState } from "react";
import { IconCheck, IconChevronDown, Spinner } from "../icons";

/** What the assistant is doing (while it works) and did (afterwards, behind a toggle). */
export function Steps({ steps, status, pending }: { steps: string[]; status?: string; pending: boolean }) {
  const [open, setOpen] = useState(false);
  if (pending) {
    const done = status ? steps.filter((s) => s !== status) : steps;
    return (
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs" aria-live="polite">
        {done.map((s) => (
          <span key={s} className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-muted ring-1 ring-line">
            <IconCheck size={11} className="text-emerald-600" />
            {s}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-50 px-2 py-0.5 text-navy-700">
          <Spinner size={11} />
          {status ?? "Writing the answer"}…
        </span>
      </div>
    );
  }
  if (!steps.length) return null;
  return (
    <div className="mb-1.5 text-xs text-muted">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition hover:bg-white hover:text-ink">
        <IconCheck size={12} className="text-emerald-600" />
        {steps.length} {steps.length === 1 ? "step" : "steps"}
        <IconChevronDown size={12} className={`transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ol className="mt-1 list-decimal space-y-0.5 pl-6">
          {steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
