"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { IconChart, IconTable } from "../icons";
import { TableGrid } from "./DataTable";
import { cell, header } from "./format";

/**
 * Categorical series colours, in a fixed order (slot 1 is the school's blue). Checked with the dataviz
 * palette validator on a white surface: lightness band, chroma, adjacent CVD separation and the
 * normal-vision floor all pass; the light slots are under 3:1 contrast, which the table view covers.
 */
export const SERIES = ["#2f5597", "#f47230", "#00b894", "#f2a600"];
const INK = { axis: "#666666", baseline: "#c2c2c2", grid: "#e7e7e7", label: "#475569" };

const isIsoDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** Axis and tooltip labels: ISO dates as "2 Nov", everything else as a cell. */
export function tickLabel(v: unknown): string {
  return isIsoDate(v) ? new Date(`${v}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : cell(v);
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: ReadonlyArray<{ name?: string | number; value?: unknown; color?: string }>; label?: unknown }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-pop">
      <p className="mb-1 font-medium text-ink">{tickLabel(label)}</p>
      {payload.map((p, i) => (
        <p key={i} className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-3 rounded" style={{ background: p.color }} aria-hidden="true" />
          <span className="font-semibold tabular-nums text-ink">{cell(p.value)}</span>
          <span className="text-muted">{String(p.name ?? "")}</span>
        </p>
      ))}
    </div>
  );
}

/** The value at the end of a line, and nowhere else (selective direct labels). */
function endLabel(last: number) {
  return function EndLabel(p: { x?: number | string; y?: number | string; value?: unknown; index?: number }) {
    if (p.index !== last || p.value === null || p.value === undefined) return null;
    return (
      <text x={Number(p.x) + 6} y={Number(p.y)} dy={4} fontSize={11} fill={INK.label}>
        {cell(p.value)}
      </text>
    );
  };
}

export function DataChart({ title, chart, x, y, rows, embedded }: { title: string; chart: "line" | "bar"; x: string; y: string[]; rows: Record<string, unknown>[]; /** Inside a card that already has the title: no frame, toggle only. */ embedded?: boolean }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const Chart = chart === "line" ? LineChart : BarChart;
  const endLabels = chart === "line" && y.length <= 4 && rows.length > 1;
  const seg = (on: boolean) => `flex h-6 items-center gap-1 rounded px-2 text-xs transition ${on ? "bg-navy-900 text-white" : "text-muted hover:text-ink"}`;

  return (
    <figure className={embedded ? "" : "mt-3 overflow-hidden rounded-xl border border-line bg-white shadow-card"}>
      <figcaption className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 ${embedded ? "" : "border-b border-line"}`}>
        {embedded ? (
          <span className="sr-only">{title}</span>
        ) : (
          <>
            <span className="text-[13px] font-semibold text-ink">{title}</span>
            <span className="text-xs text-muted">
              {rows.length} {rows.length === 1 ? "row" : "rows"}
            </span>
          </>
        )}
        <div className="ml-auto inline-flex rounded-md border border-line p-0.5" role="group" aria-label="Chart or table">
          <button type="button" className={seg(view === "chart")} onClick={() => setView("chart")} aria-pressed={view === "chart"}>
            <IconChart size={13} /> Chart
          </button>
          <button type="button" className={seg(view === "table")} onClick={() => setView("table")} aria-pressed={view === "table"}>
            <IconTable size={13} /> Table
          </button>
        </div>
      </figcaption>
      {view === "table" ? (
        <TableGrid columns={[x, ...y]} rows={rows} maxHeight={320} />
      ) : (
        <div className="h-[300px] w-full px-2 pt-3 pb-1">
          <ResponsiveContainer>
            <Chart data={rows} margin={{ top: 8, right: endLabels ? 48 : 16, bottom: 4, left: 0 }} barCategoryGap="30%" barGap={2}>
              <CartesianGrid vertical={false} stroke={INK.grid} />
              <XAxis dataKey={x} tickFormatter={tickLabel} tick={{ fontSize: 11, fill: INK.axis }} axisLine={{ stroke: INK.baseline }} tickLine={false} minTickGap={16} />
              <YAxis tick={{ fontSize: 11, fill: INK.axis }} axisLine={false} tickLine={false} width={44} />
              <Tooltip content={<ChartTooltip />} cursor={chart === "line" ? { stroke: INK.baseline } : { fill: "#f2f5fa" }} />
              {y.length > 1 && <Legend iconType={chart === "line" ? "plainline" : "rect"} iconSize={10} wrapperStyle={{ fontSize: 12, color: INK.label }} formatter={(v) => header(String(v))} />}
              {y.map((k, i) =>
                chart === "line" ? (
                  <Line key={k} type="monotone" dataKey={k} name={header(k)} stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} isAnimationActive={false}>
                    {endLabels && <LabelList dataKey={k} content={endLabel(rows.length - 1)} />}
                  </Line>
                ) : (
                  <Bar key={k} dataKey={k} name={header(k)} fill={SERIES[i % SERIES.length]} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                ),
              )}
            </Chart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}
