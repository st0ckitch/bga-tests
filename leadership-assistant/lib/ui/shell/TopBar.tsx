"use client";

import type { ReactNode } from "react";
import { IconMenu } from "../icons";
import { useShell } from "./ShellContext";

/** The page header: title, a line under it, and controls on the right. */
export function TopBar({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  const { setOpen } = useShell();
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/85 backdrop-blur">
      <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
        <button type="button" className="-ml-1 rounded-md p-1.5 text-muted hover:bg-navy-50 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <IconMenu />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-semibold text-ink">{title}</h1>
          {subtitle && <p className="hidden truncate text-xs text-muted sm:block">{subtitle}</p>}
        </div>
        <div className="ml-auto flex items-center gap-2">{children}</div>
      </div>
    </header>
  );
}
