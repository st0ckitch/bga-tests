export const SCHOOL_TZ = "Asia/Tbilisi";

export function formatTbilisi(d: Date | null | undefined): string {
  if (!d) return "never";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}
