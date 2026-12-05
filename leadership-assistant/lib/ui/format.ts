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

/** "Today, 13:05", "Yesterday, 09:01" or "2 Dec, 09:01", in Tbilisi time. */
export function formatRelativeTbilisi(d: Date | null | undefined, now = new Date()): string {
  if (!d) return "never";
  const day = (x: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TZ, day: "numeric", month: "short" }).format(x);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TZ, hour: "2-digit", minute: "2-digit" }).format(d);
  const today = day(now);
  const yesterday = day(new Date(now.getTime() - 86_400_000));
  const when = day(d);
  return `${when === today ? "Today" : when === yesterday ? "Yesterday" : when}, ${time}`;
}

/** Initials for an avatar: "Artyom Ananov" -> "AA". */
export function initials(name: string): string {
  const parts = name.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Hours within which a copy counts as fresh, by how often its sync runs (full = nightly). */
export const FRESH_HOURS: Record<string, number> = { attendance: 1, behaviour: 2.5, cover: 1.5, assessment: 2.5, full: 26 };

/**
 * How old a copy is, for a status dot: fresh (within its schedule), ageing (older, but under a day,
 * which is normal overnight and at weekends), stale (over a day: something has stopped), or never.
 */
export function ageTone(d: Date | null | undefined, now = new Date(), freshHours = 1, staleHours = 24): "fresh" | "ageing" | "stale" | "never" {
  if (!d) return "never";
  const h = (now.getTime() - d.getTime()) / 3_600_000;
  return h <= freshHours ? "fresh" : h <= staleHours ? "ageing" : "stale";
}
