"use client";

import { useMemo, useState } from "react";
import { IconDownload, IconSearch } from "../icons";
import { cell, header } from "./format";

type Row = Record<string, unknown>;

function toCsv(columns: string[], rows: Row[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [columns.map((c) => esc(header(c))).join(","), ...rows.map((r) => columns.map((c) => esc(cell(r[c]))).join(","))].join("\n");
}

function download(name: string, columns: string[], rows: Row[]) {
  const blob = new Blob(["﻿" + toCsv(columns, rows)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "table"}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** The sortable grid alone, for use inside another figure (a chart's table view). */
export function TableGrid({ columns, rows, filter = "", maxHeight = 420 }: { columns: string[]; rows: Row[]; filter?: string; maxHeight?: number }) {
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 } | null>(null);
  const numeric = useMemo(() => Object.fromEntries(columns.map((c) => [c, rows.some((r) => typeof r[c] === "number")])), [columns, rows]);
  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const filtered = needle ? rows.filter((r) => columns.some((c) => cell(r[c]).toLowerCase().includes(needle))) : rows;
    if (!sort) return filtered;
    return [...filtered].sort((a, b) => {
      const x = a[sort.col];
      const y = b[sort.col];
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir;
    });
  }, [rows, columns, filter, sort]);

  return (
    <div className="overflow-auto" style={{ maxHeight }}>
      <table className="w-full text-left text-[13px]">
        <thead className="sticky top-0 z-[1] bg-surface text-muted shadow-[inset_0_-1px_0_var(--color-line)]">
          <tr>
            {columns.map((c) => {
              const active = sort?.col === c;
              return (
                <th key={c} className={`px-3 py-2 font-medium whitespace-nowrap ${numeric[c] ? "text-right" : ""}`} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-ink"
                    onClick={() => setSort((s) => (s?.col === c ? { col: c, dir: s.dir === 1 ? -1 : 1 } : { col: c, dir: 1 }))}
                    title="Sort"
                  >
                    {header(c)}
                    <span className={`text-[9px] ${active ? "text-navy-700" : "text-transparent"}`} aria-hidden="true">
                      {active && sort.dir === -1 ? "▼" : "▲"}
                    </span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i} className="border-t border-line/70 transition-colors odd:bg-white even:bg-surface/60 hover:bg-navy-50/70">
              {columns.map((c) => (
                <td key={c} className={`px-3 py-1.5 align-top ${numeric[c] ? "text-right tabular-nums" : ""}`}>
                  {cell(r[c])}
                </td>
              ))}
            </tr>
          ))}
          {!shown.length && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center text-muted">
                {rows.length ? "No rows match the filter." : "No rows."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** A table card: title, row count, filter box (for longer tables), CSV download, sortable grid. */
export function DataTable({ title, columns, rows }: { title: string; columns: string[]; rows: Row[] }) {
  const [filter, setFilter] = useState("");
  return (
    <figure className="mt-3 overflow-hidden rounded-xl border border-line bg-white shadow-card">
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2">
        <span className="text-[13px] font-semibold text-ink">{title}</span>
        <span className="text-xs text-muted">
          {rows.length} {rows.length === 1 ? "row" : "rows"}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {rows.length > 8 && (
            <label className="relative">
              <IconSearch size={13} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter rows"
                aria-label="Filter rows"
                className="h-7 w-36 rounded-md border border-line bg-surface pr-2 pl-7 text-xs outline-none focus:border-navy-400"
              />
            </label>
          )}
          <button
            type="button"
            onClick={() => download(title, columns, rows)}
            className="flex h-7 items-center gap-1 rounded-md border border-line px-2 text-xs text-muted transition hover:bg-surface hover:text-ink"
            title="Download as CSV"
          >
            <IconDownload size={13} /> CSV
          </button>
        </div>
      </figcaption>
      <TableGrid columns={columns} rows={rows} filter={filter} />
    </figure>
  );
}
