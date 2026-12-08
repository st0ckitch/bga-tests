/** Column headers and cell values for tables and charts. */
const WORDS: Record<string, string> = { Pct: "%", Id: "ID" };

export function header(col: string): string {
  const spaced = col
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(" ")
    .map((w) => WORDS[w] ?? w)
    .join(" ")
    .replace(/ %$/, " %");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(1);
  if (Array.isArray(v)) return v.map((x) => (typeof x === "object" ? Object.values(x as object).join(": ") : String(x))).join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/**
 * Categorical series colours, in a fixed order (slot 1 is the school's blue). Checked with the dataviz
 * palette validator on a white surface: lightness band, chroma, adjacent CVD separation and the
 * normal-vision floor all pass; the light slots are under 3:1 contrast, which the table view covers.
 * Shared by the chart in the app and the chart in a PDF export.
 */
export const SERIES = ["#2f5597", "#f47230", "#00b894", "#f2a600"];

const isIsoDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** Axis and tooltip labels: ISO dates as "2 Nov", everything else as a cell. */
export function tickLabel(v: unknown): string {
  return isIsoDate(v) ? new Date(`${v}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : cell(v);
}
