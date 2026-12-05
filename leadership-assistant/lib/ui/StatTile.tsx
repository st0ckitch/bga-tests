import Link from "next/link";
import type { Tile, Tone } from "@/lib/overview";
import { IconArrowRight } from "./icons";

const DOT: Record<Tone, string> = { good: "bg-emerald-500", warn: "bg-amber-400", bad: "bg-red-500", neutral: "bg-navy-300" };

/** One headline number. Proportional figures (not tabular) on the big value, per the dataviz rules. */
export function StatTile({ tile, href }: { tile: Tile; href?: string }) {
  const to = href ?? `/?q=${encodeURIComponent(tile.ask)}`;
  return (
    <Link href={to} className="group block rounded-xl border border-line bg-white p-4 shadow-card transition hover:border-navy-300 hover:shadow-pop">
      <div className="flex min-h-[34px] items-start justify-between gap-2">
        <p className="text-[12.5px] font-medium leading-snug text-muted">{tile.label}</p>
        <span className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-full ${DOT[tile.tone]}`} aria-hidden="true" />
      </div>
      {tile.value !== null ? (
        <p className="mt-2 text-[30px] font-semibold leading-none tracking-tight text-ink">{tile.value}</p>
      ) : (
        <p className="mt-3 text-[15px] font-medium leading-none text-muted">No data</p>
      )}
      <p className="mt-2 line-clamp-2 text-xs leading-snug text-muted">{tile.note}</p>
      <p className="mt-2 flex items-center gap-1 text-[11.5px] font-medium text-navy-600 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
        Ask the assistant <IconArrowRight size={13} />
      </p>
    </Link>
  );
}
