"use client";

import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { header } from "./format";

const COLORS = ["#12284c", "#c2410c", "#0f766e", "#7c3aed"];

export function DataChart({ title, chart, x, y, rows }: { title: string; chart: "line" | "bar"; x: string; y: string[]; rows: Record<string, unknown>[] }) {
  const Chart = chart === "line" ? LineChart : BarChart;
  return (
    <figure className="mt-3 rounded-lg border border-gray-200 bg-white p-3">
      <figcaption className="mb-2 text-sm font-medium">{title}</figcaption>
      <div className="h-64 w-full">
        <ResponsiveContainer>
          <Chart data={rows} margin={{ top: 5, right: 10, bottom: 5, left: -10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis dataKey={x} tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            {y.length > 1 && <Legend formatter={(v) => header(String(v))} />}
            {y.map((k, i) =>
              chart === "line" ? (
                <Line key={k} type="monotone" dataKey={k} name={header(k)} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={false} />
              ) : (
                <Bar key={k} dataKey={k} name={header(k)} fill={COLORS[i % COLORS.length]} />
              ),
            )}
          </Chart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
