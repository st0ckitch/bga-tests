/** A small status badge: colour plus a word, never colour alone. */
const TONES: Record<string, string> = {
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  partial: "bg-amber-50 text-amber-800 ring-amber-200",
  failed: "bg-red-50 text-red-700 ring-red-200",
  running: "bg-navy-50 text-navy-700 ring-navy-200",
  neutral: "bg-surface text-muted ring-line",
};

/** With no children the status word is shown, capitalised; children are shown as written. */
export function Badge({ status, children }: { status: string; children?: React.ReactNode }) {
  const tone = TONES[status] ?? TONES.neutral;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${children === undefined ? "capitalize" : ""} ring-1 ring-inset ${tone}`}>
      {status === "running" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {children ?? status}
    </span>
  );
}
