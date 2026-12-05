import type { ReactNode } from "react";

/** A white panel with a title row. `flush` lets a table reach the edges. */
export function Card({ title, subtitle, action, flush, children, className = "" }: { title: string; subtitle?: string; action?: ReactNode; flush?: boolean; children: ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-xl border border-line bg-white shadow-card ${className}`}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        </div>
        {action && <div className="ml-auto flex items-center gap-2 text-xs">{action}</div>}
      </header>
      <div className={flush ? "" : "p-4"}>{children}</div>
    </section>
  );
}
