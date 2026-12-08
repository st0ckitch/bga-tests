/**
 * A chart from an answer as SVG for a PDF export (DECISIONS.md D63). It follows the app's chart
 * (lib/ui/chat/DataChart.tsx): the same series colours in the same order, one y axis from zero,
 * a recessive grid, bars with rounded data ends, 2pt lines, a legend for two or more series and the
 * value at the end of each line. A printed chart has no tooltip, so the export puts the values
 * in a table under it.
 */
import { cell, header, SERIES, tickLabel } from "@/lib/ui/chat/format";
import { fontRuns, measure } from "./fonts";
import { COLOR } from "./text";

export interface ChartSpec {
  chart: "line" | "bar";
  x: string;
  y: string[];
  rows: Record<string, unknown>[];
}

const FONT = 7.5;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (n: number) => Math.round(n * 10) / 10;

/** SVG text with each run in a font that has its characters. */
function label(value: string, x: number, y: number, attrs = ""): string {
  const runs = fontRuns(value);
  if (!runs.length) return "";
  return `<text x="${r1(x)}" y="${r1(y)}" font-size="${FONT}" ${attrs}>${runs.map((r) => `<tspan font-family="${r.font}">${esc(r.text)}</tspan>`).join("")}</text>`;
}

/** Text cut to a width, with an ellipsis. */
function fit(value: string, width: number): string {
  if (measure(value, FONT) <= width) return value;
  const chars = [...value];
  while (chars.length > 1 && measure(`${chars.join("")}…`, FONT) > width) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function niceStep(range: number, count: number): number {
  const raw = range / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
}

/**
 * Y axis ticks, about four round steps. Bars always start at zero. A line starts at zero too unless
 * its values sit in a narrow band far from it (attendance between 88% and 95%), where a zero axis
 * would flatten the trend the chart is there to show.
 */
export function yTicks(values: number[], chart: "line" | "bar" = "bar"): number[] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const narrow = chart === "line" && min > 0 && max - min < max * 0.5;
  const lo = narrow ? min : Math.min(0, min);
  let hi = Math.max(narrow ? max : 0, max);
  if (hi === lo) hi = lo + 1;
  const step = niceStep(hi - lo, 4);
  const ticks: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

const tickText = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2))));

/** The series names with their colours, for the legend drawn above the chart. */
export function chartLegend(spec: ChartSpec): { name: string; color: string }[] {
  return spec.y.length > 1 ? spec.y.map((k, i) => ({ name: header(k), color: SERIES[i % SERIES.length] })) : [];
}

/** The chart as an SVG string of the given size in points, or null when it has no values. */
export function chartSvg(spec: ChartSpec, width: number, height: number): string | null {
  const { chart, x, y, rows } = spec;
  const values = rows.flatMap((r) => y.map((k) => num(r[k]))).filter((v): v is number => v !== null);
  if (!values.length || !rows.length) return null;

  const ticks = yTicks(values, chart);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const endLabels = chart === "line" && y.length <= 4 && rows.length > 1;
  const lastIndex = y.map((k) => rows.map((r) => num(r[k])).findLastIndex((v) => v !== null));
  const endWidth = endLabels ? Math.max(...y.map((k, s) => (lastIndex[s] >= 0 ? measure(cell(rows[lastIndex[s]][k]), FONT) : 0))) + 8 : 0;

  const left = Math.max(...ticks.map((t) => measure(tickText(t), FONT))) + 8;
  const right = width - Math.max(endWidth, 6);
  const top = 6;
  const bottom = height - 16;
  const plotW = right - left;
  const yAt = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const band = plotW / rows.length;
  const xAt = (i: number) => (chart === "bar" ? left + band * (i + 0.5) : rows.length === 1 ? left + plotW / 2 : left + 4 + ((plotW - 8) * i) / (rows.length - 1));

  const out: string[] = [];
  // Grid and axis: light lines at each tick, the baseline (zero, or the bottom of the axis) darker.
  const base = lo <= 0 && hi >= 0 ? 0 : lo;
  for (const t of ticks) {
    out.push(`<line x1="${r1(left)}" y1="${r1(yAt(t))}" x2="${r1(right)}" y2="${r1(yAt(t))}" stroke="${t === base ? COLOR.baseline : COLOR.grid}" stroke-width="${t === base ? 0.8 : 0.5}"/>`);
    out.push(label(tickText(t), left - 5, yAt(t) + 2.6, `fill="${COLOR.axis}" text-anchor="end"`));
  }

  // X labels: every k-th, so they do not run into each other, each cut to the room it has.
  const texts = rows.map((r) => tickLabel(r[x]));
  const widest = Math.max(...texts.map((t) => measure(t, FONT)));
  const step = xAt(1) - xAt(0) || plotW;
  const every = Math.max(1, Math.ceil((Math.min(widest, 90) + 6) / step));
  texts.forEach((t, i) => {
    if (i % every === 0) out.push(label(fit(t, every * step - 4), xAt(i), bottom + 11, `fill="${COLOR.axis}" text-anchor="middle"`));
  });

  if (chart === "bar") {
    const gap = y.length > 1 ? 1.5 : 0;
    const barW = Math.max(1, Math.min(24, (band * 0.7 - gap * (y.length - 1)) / y.length));
    const zero = yAt(Math.max(lo, Math.min(0, hi)));
    rows.forEach((r, i) => {
      const start = xAt(i) - (barW * y.length + gap * (y.length - 1)) / 2;
      y.forEach((k, s) => {
        const v = num(r[k]);
        if (v === null || v === 0) return;
        const x0 = start + s * (barW + gap);
        const yv = yAt(v);
        const h = Math.abs(zero - yv);
        const rad = Math.min(3, barW / 2, h);
        const tip = yv;
        const d = v > 0
          ? `M${r1(x0)} ${r1(zero)}V${r1(tip + rad)}Q${r1(x0)} ${r1(tip)} ${r1(x0 + rad)} ${r1(tip)}H${r1(x0 + barW - rad)}Q${r1(x0 + barW)} ${r1(tip)} ${r1(x0 + barW)} ${r1(tip + rad)}V${r1(zero)}Z`
          : `M${r1(x0)} ${r1(zero)}V${r1(tip - rad)}Q${r1(x0)} ${r1(tip)} ${r1(x0 + rad)} ${r1(tip)}H${r1(x0 + barW - rad)}Q${r1(x0 + barW)} ${r1(tip)} ${r1(x0 + barW)} ${r1(tip - rad)}V${r1(zero)}Z`;
        out.push(`<path d="${d}" fill="${SERIES[s % SERIES.length]}"/>`);
      });
    });
  } else {
    y.forEach((k, s) => {
      const color = SERIES[s % SERIES.length];
      // A gap in the data is a gap in the line.
      let seg: string[] = [];
      const flush = () => {
        if (seg.length === 1) out.push(`<circle cx="${seg[0].split(" ")[0]}" cy="${seg[0].split(" ")[1]}" r="1.8" fill="${color}"/>`);
        else if (seg.length > 1) out.push(`<polyline points="${seg.join(" ")}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
        seg = [];
      };
      rows.forEach((r, i) => {
        const v = num(r[k]);
        if (v === null) flush();
        else seg.push(`${r1(xAt(i))} ${r1(yAt(v))}`);
      });
      flush();
    });
    if (endLabels) {
      // The value at the end of each line, moved apart where two would overlap.
      const ends = y
        .map((k, s) => ({ s, i: lastIndex[s], v: lastIndex[s] >= 0 ? num(rows[lastIndex[s]][k]) : null }))
        .filter((e): e is { s: number; i: number; v: number } => e.v !== null)
        .map((e) => ({ ...e, at: yAt(e.v) + 2.6 }))
        .sort((a, b) => a.at - b.at);
      for (let j = 1; j < ends.length; j++) if (ends[j].at - ends[j - 1].at < 9) ends[j].at = ends[j - 1].at + 9;
      for (const e of ends) out.push(label(cell(e.v), xAt(e.i) + 5, e.at, `fill="${COLOR.label}"`));
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r1(width)}" height="${r1(height)}" viewBox="0 0 ${r1(width)} ${r1(height)}">${out.join("")}</svg>`;
}
