"use client";

import { IconClock } from "../icons";

const AS_OF = "Data as of:";

/** The "How I got this" footer: the as-of time up front, the lookups behind a toggle. */
export function HowFooter({ lines }: { lines: string[] }) {
  const asOf = lines.find((l) => l.startsWith(AS_OF));
  const rest = lines.filter((l) => l !== asOf);
  return (
    <div className="mt-3 border-t border-line pt-2.5 text-xs text-muted">
      {asOf && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <IconClock size={13} className="shrink-0" />
          <span className="font-medium text-ink/70">Data as of</span>
          {asOf
            .slice(AS_OF.length)
            .split(" · ")
            .map((p) => p.trim())
            .filter(Boolean)
            .map((p) => (
              <span key={p} className="rounded-md bg-navy-50 px-1.5 py-0.5 text-navy-700">
                {p}
              </span>
            ))}
        </p>
      )}
      {rest.length > 0 && (
        <details className={asOf ? "mt-1.5" : ""}>
          <summary className="cursor-pointer select-none hover:text-ink">
            How I got this ({rest.length} {rest.length === 1 ? "lookup" : "lookups"})
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {rest.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
