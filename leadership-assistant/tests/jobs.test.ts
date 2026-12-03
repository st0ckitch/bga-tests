/** Scheduled jobs against Postgres: one job at a time, due-ness, transform after sync. */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { syncJobs } from "@/db/schema";
import type { CallLogger } from "@/lib/bromcom/client";
import { findEntity } from "@/lib/bromcom/entities";
import { claimDueJobs, runTick } from "@/lib/bromcom/jobs";
import type { JobDef } from "@/lib/bromcom/schedule";
import { freshTestDb, hasTestDb } from "./helpers/db";
import { fakeClient } from "./helpers/fakeBromcom";
import { SANDBOX } from "./helpers/sandboxFixture";

const JOB: JobDef = { name: "people-test", mode: "full", everyMinutes: 60, entities: () => ["Students", "YearGroups"].map((e) => findEntity(e)!) };

describe.skipIf(!hasTestDb)("scheduled jobs", () => {
  let db: Db;
  const deps = () => ({ db, clientFactory: (logger: CallLogger) => fakeClient(SANDBOX, { logger }) });

  beforeAll(async () => {
    db = await freshTestDb();
  });
  afterAll(async () => {
    await db?.$client.end();
  });
  beforeEach(async () => {
    await db.execute(sql`truncate sync_jobs, sync_runs, bromcom_call_log restart identity`);
  });

  it("runs a due job, records it, and rebuilds the affected model tables", async () => {
    const now = new Date("2026-12-02T10:00:00Z");
    const { outcomes } = await runTick(deps(), now, [JOB]);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].status).toBe("success");
    expect(outcomes[0].transform.map((t) => [t.target, t.status])).toEqual(
      expect.arrayContaining([
        ["students", "built"],
        ["year_groups", "built"],
      ]),
    );
    const [job] = await db.select().from(syncJobs);
    expect(job).toMatchObject({ job: "people-test", status: "success" });
    // Not due again 10 minutes later.
    expect((await runTick(deps(), new Date("2026-12-02T10:10:00Z"), [JOB])).outcomes).toEqual([]);
  });

  it("never starts while another job is running", async () => {
    await db.insert(syncJobs).values({ job: "nightly-full", status: "running", startedAt: new Date("2026-12-02T09:50:00Z") });
    const r = await claimDueJobs(db, new Date("2026-12-02T10:00:00Z"), [JOB]);
    expect(r).toEqual({ claimed: [], busy: "nightly-full" });
  });

  it("ignores a running row older than 3 hours (crashed run)", async () => {
    await db.insert(syncJobs).values({ job: "nightly-full", status: "running", startedAt: new Date("2026-12-02T06:00:00Z") });
    const r = await claimDueJobs(db, new Date("2026-12-02T10:00:00Z"), [JOB]);
    expect(r.claimed.map((c) => c.job.name)).toEqual(["people-test"]);
  });

  it("two ticks at the same moment claim the job once", async () => {
    const now = new Date("2026-12-02T10:00:00Z");
    const [a, b] = await Promise.all([claimDueJobs(db, now, [JOB]), claimDueJobs(db, now, [JOB])]);
    expect(a.claimed.length + b.claimed.length).toBe(1);
  });
});

describe.skipIf(!hasTestDb)("restart", () => {
  it("a restart releases jobs left running by the old process", async () => {
    const { freshTestDb } = await import("./helpers/db");
    const { releaseInterruptedJobs } = await import("@/lib/bromcom/jobs");
    const db = await freshTestDb();
    await db.insert(syncJobs).values({ job: "nightly-full", status: "running", startedAt: new Date() });
    expect(await releaseInterruptedJobs(db)).toBe(1);
    expect((await claimDueJobs(db, new Date("2026-12-02T10:00:00Z"), [JOB])).claimed).toHaveLength(1);
    await db.$client.end();
  });
});

describe.skipIf(!hasTestDb)("retries", () => {
  it("a failed nightly run is retried on the next tick the same day", async () => {
    const { freshTestDb } = await import("./helpers/db");
    const db = await freshTestDb();
    const nightly: JobDef = { name: "nightly-test", mode: "full", dailyAt: { hour: 3, minute: 0 }, entities: () => [] };
    await db.insert(syncJobs).values({ job: "nightly-test", status: "failed", startedAt: new Date("2026-12-02T08:00:00Z") });
    expect((await claimDueJobs(db, new Date("2026-12-02T08:30:00Z"), [nightly])).claimed).toHaveLength(1);
    await db.update(syncJobs).set({ status: "success" });
    expect((await claimDueJobs(db, new Date("2026-12-02T09:00:00Z"), [nightly])).claimed).toHaveLength(0);
    await db.$client.end();
  });
});

describe.skipIf(!hasTestDb)("data model per group", () => {
  it("rebuilds the model after each group, so a later failure does not hide earlier data", async () => {
    const { freshTestDb } = await import("./helpers/db");
    const db = await freshTestDb();
    const job: JobDef = { name: "two-groups", mode: "full", everyMinutes: 60, entities: () => ["Students", "Attendances"].map((e) => findEntity(e)!) };
    // Attendances is missing from the fake API (404), Students works.
    const { outcomes } = await runTick({ db, clientFactory: (logger: CallLogger) => fakeClient({ Students: SANDBOX.Students }, { logger }) }, new Date("2026-12-02T10:00:00Z"), [job]);
    expect(outcomes[0].status).toBe("partial");
    expect(outcomes[0].transform.find((t) => t.target === "students")).toMatchObject({ status: "built", rows: 6 });
    await db.$client.end();
  });
});

describe.skipIf(!hasTestDb)("switching school", () => {
  it("clears the previous school's data before the first sync of a new school", async () => {
    const { fixtureDb } = await import("./helpers/fixtureDb");
    const { ensureSchool, storedSchoolId } = await import("@/lib/bromcom/school");
    const { appUsers } = await import("@/db/schema");
    const db = await fixtureDb(); // synced as school 20001
    await db.insert(appUsers).values({ email: "t@bga.ge", bromcomStaffId: "501" });
    expect(await storedSchoolId(db)).toBe("20001");
    expect(await ensureSchool(db, "20001")).toEqual({ wiped: false, previous: "20001" });

    expect(await ensureSchool(db, "17579")).toEqual({ wiped: true, previous: "20001" });
    const counts = (await db.execute(
      `select (select count(*) from school.students)::int s, (select count(*) from bromcom_students)::int r, (select count(*) from sync_runs)::int runs` as never,
    )) as unknown as { s: number; r: number; runs: number }[];
    expect(counts[0]).toEqual({ s: 0, r: 0, runs: 0 });
    const [u] = await db.select().from(appUsers);
    expect(u.bromcomStaffId).toBeNull();
    await db.$client.end();
  });

  it("the first tick after a switch runs the full sync at once, whatever the old school ran today", async () => {
    const { fixtureDb } = await import("./helpers/fixtureDb");
    const { claimTick } = await import("@/lib/bromcom/jobs");
    const db = await fixtureDb(); // synced as school 20001
    const nightly: JobDef = { name: "nightly-test", mode: "full", dailyAt: { hour: 3, minute: 0 }, entities: () => [] };
    // The old school's full sync already ran today (03:00 Tbilisi), so by the history alone nothing is due.
    await db.insert(syncJobs).values({ job: "nightly-test", status: "success", startedAt: new Date("2026-12-02T23:00:00Z") });
    const now = new Date("2026-12-03T09:00:00Z");
    const sameSchool = { db, clientFactory: (logger: CallLogger) => fakeClient(SANDBOX, { logger }) };
    expect((await claimTick(sameSchool, now, [nightly])).claimed).toHaveLength(0);

    const newSchool = { db, clientFactory: (logger: CallLogger) => fakeClient(SANDBOX, { logger, schoolId: "17579" }) };
    expect((await claimTick(newSchool, now, [nightly])).claimed.map((c) => c.job.name)).toEqual(["nightly-test"]);
    const left = (await db.execute(`select (select count(*) from bromcom_students)::int r` as never)) as unknown as { r: number }[];
    expect(left[0].r).toBe(0);
    await db.$client.end();
  });
});
