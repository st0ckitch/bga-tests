/**
 * Freshness within one chat turn: tools ask for an area to be fresh before they read it, parallel
 * tool calls share one refresh, and the turn remembers what each answer relied on so the user can
 * be told "as of 13:05". Without Bromcom access (tests) nothing is refreshed and only the age of the
 * copy is reported.
 */
import type { Db } from "@/db";
import { ensureFresh, type Freshness, freshnessOverview, lastSynced, REFRESH_AREAS, type RefreshArea } from "@/lib/bromcom/refresh";
import type { SyncDeps } from "@/lib/bromcom/sync";
import { formatTbilisi } from "@/lib/ui/format";

export const AREA_LABELS: Record<RefreshArea, string> = { attendance: "attendance", behaviour: "behaviour", cover: "cover", assessment: "marks" };

export class TurnFreshness {
  /** Latest state per area this turn touched. */
  readonly used = new Map<RefreshArea, Freshness>();
  private pending = new Map<RefreshArea, Promise<Freshness>>();

  constructor(
    private readonly db: Db,
    private readonly deps: SyncDeps | null,
    private readonly status?: (text: string) => void,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Make the area at most maxAgeMs old (when Bromcom access is available) and record its age. */
  ensure(area: RefreshArea, maxAgeMs: number): Promise<Freshness> {
    const inFlight = this.pending.get(area);
    if (inFlight) return inFlight;
    const p = this.run(area, maxAgeMs).finally(() => this.pending.delete(area));
    this.pending.set(area, p);
    return p;
  }

  private async run(area: RefreshArea, maxAgeMs: number): Promise<Freshness> {
    let f: Freshness;
    if (!this.deps) {
      f = { area, asOf: await lastSynced(this.db, area), refreshed: false, skipped: "fresh" };
    } else {
      const asOf = await lastSynced(this.db, area);
      const stale = !asOf || this.now().getTime() - asOf.getTime() >= maxAgeMs;
      if (stale) this.status?.(`Refreshing ${AREA_LABELS[area]} from Bromcom`);
      f = await ensureFresh(this.deps, area, maxAgeMs, this.now());
    }
    // Keep the best state seen this turn: a refresh outranks an earlier "fresh" check.
    const prev = this.used.get(area);
    if (!prev || f.refreshed || !prev.refreshed) this.used.set(area, f);
    return f;
  }

  /** "behaviour 4 Dec, 13:05 (refreshed now)" per area used, for tool results and the How line. */
  describe(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [area, f] of this.used) out[AREA_LABELS[area]] = describeFreshness(f);
    return out;
  }
}

/** One line for the system prompt: when each area's copy was taken. */
export async function freshnessLine(db: Db): Promise<string> {
  const o = await freshnessOverview(db);
  const areas = REFRESH_AREAS.map((a) => `${AREA_LABELS[a]} ${formatTbilisi(o.areas[a])}`).join(", ");
  return `Copy of Bromcom taken (Tbilisi time): ${areas}; people, classes and timetable ${formatTbilisi(o.full)} (full sync).`;
}

export function describeFreshness(f: Freshness): string {
  const when = f.asOf ? formatTbilisi(f.asOf) : "never synced";
  if (f.refreshed) return `${when} (refreshed now)`;
  if (f.skipped === "failed") return `${when} (refresh failed)`;
  if (f.skipped === "busy") return `${when} (a sync is running)`;
  return when;
}
