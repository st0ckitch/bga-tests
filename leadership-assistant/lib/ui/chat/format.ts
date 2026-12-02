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
