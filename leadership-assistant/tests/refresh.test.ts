/** On-demand refresh (DECISIONS D55): a stale copy is refreshed before a question about recent days; a fresh one is used as it is. */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { syncJobs } from "@/db/schema";
import { describeFreshness, freshnessLine, TurnFreshness } from "@/lib/ai/freshness";
import type { CallLogger } from "@/lib/bromcom/client";
import { ALL_ENTITIES } from "@/lib/bromcom/entities";
import { AUTO_MAX_AGE_MS, ensureFresh, FORCED_MIN_AGE_MS, lastSynced, REFRESH_AREAS } from "@/lib/bromcom/refresh";
import { formatTbilisi } from "@/lib/ui/format";
import { hasTestDb } from "./helpers/db";
import { fakeClient } from "./helpers/fakeBromcom";
import { fixtureDb } from "./helpers/fixtureDb";
import { SANDBOX } from "./helpers/sandboxFixture";

/** The fixture school with an empty answer for every entity it lacks, so whole jobs succeed. */
export const FULL_FIXTURE: Record<string, Record<string, unknown>[]> = Object.fromEntries(ALL_ENTITIES.map((e) => [e.entity, SANDBOX[e.entity] ?? []]));

describe.skipIf(!hasTestDb)("on-demand refresh", () => {
  let db: Db;
  const deps = (data = FULL_FIXTURE) => ({ db, clientFactory: (logger: CallLogger) => fakeClient(data, { logger }) });
  const now = new Date("2026-12-04T09:00:00Z"); // 13:00 in Tbilisi
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
  const done = (job: string, minutesAgo: number) => ({ job, status: "success", startedAt: at(minutesAgo), finishedAt: at(minutesAgo - 0.5) });

  beforeAll(async () => {
    db = await fixtureDb();
  });
  afterAll(async () => {
    await db?.$client.end();
  });
  beforeEach(async () => {
    await db.execute(sql`truncate sync_jobs, sync_runs, bromcom_call_log restart identity`);
  });

  it("a copy younger than 5 minutes is used as it is", async () => {
    await db.insert(syncJobs).values(done("behaviour", 3));
    const f = await ensureFresh(deps(), "behaviour", AUTO_MAX_AGE_MS, now);
    expect(f).toEqual({ area: "behaviour", asOf: at(3), refreshed: false, skipped: "fresh" });
    expect(await db.select().from(syncJobs)).toHaveLength(1);
  });

  it("a stale copy is refreshed by running the area's own job now", async () => {
    await db.insert(syncJobs).values(done("behaviour", 90));
    const f = await ensureFresh(deps(), "behaviour", AUTO_MAX_AGE_MS, now);
    expect(f).toEqual({ area: "behaviour", asOf: now, refreshed: true });
    const jobs = await db.select().from(syncJobs).orderBy(syncJobs.id);
    expect(jobs.map((j) => [j.job, j.status])).toEqual([
      ["behaviour", "success"],
      ["behaviour", "success"],
    ]);
    expect(jobs[1].startedAt).toEqual(now);
    expect(await lastSynced(db, "behaviour")).toEqual(now);
  });

  it("a copy that was never taken is fetched whatever the age limit", async () => {
    const f = await ensureFresh(deps(), "cover", Number.POSITIVE_INFINITY, now);
    expect(f).toMatchObject({ area: "cover", asOf: now, refreshed: true });
  });

  it("'check again' fetches anew unless the copy is under a minute old", async () => {
    await db.insert(syncJobs).values(done("behaviour", 0.5));
    expect((await ensureFresh(deps(), "behaviour", FORCED_MIN_AGE_MS, now)).skipped).toBe("fresh");
    await db.execute(sql`truncate sync_jobs restart identity`);
    await db.insert(syncJobs).values(done("behaviour", 2));
    expect((await ensureFresh(deps(), "behaviour", FORCED_MIN_AGE_MS, now)).refreshed).toBe(true);
  });

  it("a full sync counts as a refresh of every area; running and failed jobs do not count", async () => {
    await db.insert(syncJobs).values([
      done("nightly-full", 200),
      { job: "behaviour", status: "failed", startedAt: at(50), finishedAt: at(49) },
      { job: "behaviour", status: "running", startedAt: at(1) },
    ]);
    for (const area of REFRESH_AREAS) expect(await lastSynced(db, area)).toEqual(at(200));
  });

  it("never refreshes while another job is running", async () => {
    await db.insert(syncJobs).values({ job: "nightly-full", status: "running", startedAt: at(1) });
    const f = await ensureFresh(deps(), "cover", AUTO_MAX_AGE_MS, now);
    expect(f).toEqual({ area: "cover", asOf: null, refreshed: false, skipped: "busy" });
    expect(await db.select().from(syncJobs)).toHaveLength(1);
  });

  it("a failed fetch leaves the copy and its time as they were", async () => {
    await db.insert(syncJobs).values(done("behaviour", 90));
    const f = await ensureFresh(deps({}), "behaviour", AUTO_MAX_AGE_MS, now);
    expect(f).toEqual({ area: "behaviour", asOf: at(90), refreshed: false, skipped: "failed" });
    expect(await lastSynced(db, "behaviour")).toEqual(at(90));
    const [, failed] = await db.select().from(syncJobs).orderBy(syncJobs.id);
    expect(failed).toMatchObject({ job: "behaviour", status: "failed" });
  });

  it("parallel tool calls in one turn share one refresh, and the turn remembers it", async () => {
    await db.insert(syncJobs).values(done("behaviour", 90));
    const status: string[] = [];
    const turn = new TurnFreshness(db, deps(), (s) => status.push(s), () => now);
    const [a, b] = await Promise.all([turn.ensure("behaviour", AUTO_MAX_AGE_MS), turn.ensure("behaviour", AUTO_MAX_AGE_MS)]);
    expect(a).toBe(b);
    expect(a.refreshed).toBe(true);
    expect((await db.select().from(syncJobs)).filter((j) => j.job === "behaviour")).toHaveLength(2);
    expect(status).toEqual(["Refreshing behaviour from Bromcom"]);
    // A later check in the same turn finds the copy fresh, but the turn still reports the refresh.
    expect((await turn.ensure("behaviour", AUTO_MAX_AGE_MS)).skipped).toBe("fresh");
    expect(turn.describe()).toEqual({ behaviour: "4 Dec, 13:00 (refreshed now)" });
  });

  it("without Bromcom access a turn only reports the copy's age", async () => {
    await db.insert(syncJobs).values(done("attendance-recent", 90));
    const turn = new TurnFreshness(db, null, undefined, () => now);
    expect(await turn.ensure("attendance", AUTO_MAX_AGE_MS)).toEqual({ area: "attendance", asOf: at(90), refreshed: false, skipped: "fresh" });
    expect(await db.select().from(syncJobs)).toHaveLength(1);
    expect(turn.describe()).toEqual({ attendance: formatTbilisi(at(90)) });
  });

  it("describes each state for the user", () => {
    const asOf = new Date("2026-12-04T09:05:00Z");
    expect(describeFreshness({ area: "behaviour", asOf, refreshed: true })).toBe("4 Dec, 13:05 (refreshed now)");
    expect(describeFreshness({ area: "behaviour", asOf, refreshed: false, skipped: "fresh" })).toBe("4 Dec, 13:05");
    expect(describeFreshness({ area: "behaviour", asOf, refreshed: false, skipped: "failed" })).toBe("4 Dec, 13:05 (refresh failed)");
    expect(describeFreshness({ area: "behaviour", asOf: null, refreshed: false, skipped: "busy" })).toBe("never synced (a sync is running)");
  });

  it("the system prompt line names every area", async () => {
    await db.insert(syncJobs).values({ job: "nightly-full", status: "success", startedAt: new Date("2026-12-03T23:00:00Z"), finishedAt: new Date("2026-12-03T23:01:00Z") });
    expect(await freshnessLine(db)).toBe("Copy of Bromcom taken (Tbilisi time): attendance 4 Dec, 03:00, behaviour 4 Dec, 03:00, cover 4 Dec, 03:00, marks 4 Dec, 03:00; people, classes and timetable 4 Dec, 03:00 (full sync).");
    await db.execute(sql`truncate sync_jobs restart identity`);
    expect(await freshnessLine(db)).toMatch(/^Copy of Bromcom taken \(Tbilisi time\): attendance never, behaviour never/);
  });
});
