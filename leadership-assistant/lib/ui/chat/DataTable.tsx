"use client";

import { useMemo, useState } from "react";
import { cell, header } from "./format";

export function DataTable({ title, columns, rows }: { title: string; columns: string[]; rows: Record<string, unknown>[] }) {
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = a[sort.col];
      const y = b[sort.col];
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir;
    });
  }, [rows, sort]);

  return (
    <figure className="mt-3 overflow-hidden rounded-lg border border-gray-200 bg-white">
      <figcaption className="flex items-center justify-between border-b border-gray-100 px-3 py-2 text-sm font-medium">
        <span>{title}</span>
        <span className="text-xs font-normal text-gray-500">{rows.length} rows</span>
      </figcaption>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-gray-50 text-gray-600">
            <tr>
              {columns.map((c) => (
                <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    className="hover:text-gray-900"
                    onClick={() => setSort((s) => (s?.col === c ? { col: c, dir: s.dir === 1 ? -1 : 1 } : { col: c, dir: 1 }))}
                  >
                    {header(c)}
                    {sort?.col === c ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r, i) => (
              <tr key={i} className="border-t border-gray-100">
                {columns.map((c) => (
                  <td key={c} className={`px-3 py-1.5 ${typeof r[c] === "number" ? "text-right tabular-nums" : ""}`}>
                    {cell(r[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
