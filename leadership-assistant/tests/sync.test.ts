/** Sync runner and user matching against a real Postgres (DATABASE_URL_TEST). */
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { appUsers, bromcomCallLog, bromcomStaff, bromcomStudents, syncRuns, userRoles } from "@/db/schema";
import { refreshUserAccess, upsertUserOnLogin } from "@/lib/auth/users";
import type { CallLogger } from "@/lib/bromcom/client";
import { findEntity } from "@/lib/bromcom/entities";
import { lastSuccessfulSync, syncEntity, syncGroup } from "@/lib/bromcom/sync";
import { freshTestDb, hasTestDb } from "./helpers/db";
import { fakeClient } from "./helpers/fakeBromcom";

// Fixture rows use Bromcom's documented column names (docs/bromcom-v2-columns.md).
const students = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ studentID: from + i, legalFullName: `Student ${from + i}` }));
const staff = [
  { staffID: 501, legalFullName: "Nino Beridze", workEmail: "N.Beridze@bga.ge", bankAccountNumber: "12345678" },
  { staffID: 502, legalFullName: "Giorgi Kapanadze", workEmail: "g.kapanadze@bga.ge", bankAccountNumber: "87654321" },
];

describe.skipIf(!hasTestDb)("sync runner (Postgres)", () => {
  let db: Db;
  let data: Record<string, Record<string, unknown>[]>;
  const deps = () => ({ db, clientFactory: (logger: CallLogger) => fakeClient(data, { logger, pageSize: 10 }) });
  const def = (name: string) => findEntity(name)!;

  beforeAll(async () => {
    db = await freshTestDb();
  });
  afterAll(async () => {
    await db?.$client.end();
  });
  beforeEach(async () => {
    await db.execute(sql`truncate sync_runs, bromcom_call_log, bromcom_students, bromcom_staff, bromcom_staff_flat_view, app_users, user_roles restart identity cascade`);
    data = { Students: students(25), Staff: staff };
  });

  it("loads all pages into the raw table with synced_at and a sync_runs row with counts", async () => {
    const r = await syncEntity(deps(), def("Students"));
    expect(r).toMatchObject({ status: "success", rowsFetched: 25, rowsUpserted: 25, rowsDeleted: 0, keyFields: ["studentID"] });

    const rows = await db.select().from(bromcomStudents).orderBy(asc(sql`(${bromcomStudents.data}->>'studentID')::int`));
    expect(rows).toHaveLength(25);
    expect(rows[0]).toMatchObject({ id: "1", data: { studentID: 1, legalFullName: "Student 1" } });
    expect(rows[0].syncedAt).toBeInstanceOf(Date);

    const [run] = await db.select().from(syncRuns).where(eq(syncRuns.id, r.runId));
    expect(run).toMatchObject({ entity: "Students", groupName: "people", status: "success", schoolId: "20001", pages: 3, rowsFetched: 25, columns: ["studentID", "legalFullName"] });
    expect(run.finishedAt).toBeInstanceOf(Date);

    const calls = await db.select().from(bromcomCallLog).where(eq(bromcomCallLog.syncRunId, r.runId));
    expect(calls.map((c) => c.rows)).toEqual([10, 10, 5]);
    expect(JSON.stringify(calls)).not.toContain("TOP-SECRET-VALUE");
  });

  it("upserts changed rows and deletes rows Bromcom no longer returns", async () => {
    await syncEntity(deps(), def("Students"));
    data.Students = students(24); // student 25 left
    data.Students[0] = { studentID: 1, legalFullName: "Renamed" };
    const r = await syncEntity(deps(), def("Students"));
    expect(r).toMatchObject({ rowsFetched: 24, rowsDeleted: 1 });
    const [one] = await db.select().from(bromcomStudents).where(eq(bromcomStudents.id, "1"));
    expect(one.data.legalFullName).toBe("Renamed");
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(bromcomStudents);
    expect(n).toBe(24);
  });

  it("keeps rows and warns when the count drops sharply (e.g. lawful basis = Consent)", async () => {
    await syncEntity(deps(), def("Students"));
    data.Students = students(5);
    const r = await syncEntity(deps(), def("Students"));
    expect(r.status).toBe("success");
    expect(r.rowsDeleted).toBe(0);
    expect(r.warning).toMatch(/fell from 25 to 5/);
    expect(r.warning).toMatch(/lawful basis/);
  });

  it("an incremental run never deletes", async () => {
    await syncEntity(deps(), def("Students"));
    data.Students = students(24);
    const r = await syncEntity(deps(), def("Students"), { mode: "incremental", filter: "startDate >= '2026-01-01'" });
    expect(r.rowsDeleted).toBe(0);
  });

  it("records a failure without touching existing data", async () => {
    await syncEntity(deps(), def("Students"));
    data.Students = [{ legalFullName: "a" }, { legalFullName: "a" }]; // key column missing
    const r = await syncEntity(deps(), def("Students"));
    expect(r.status).toBe("failed");
    expect(r.error).toMatch(/Real columns: legalFullName/);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(bromcomStudents);
    expect(n).toBe(25);
  });

  it("a failing entity does not stop the rest of the group", async () => {
    // Only Students and Staff exist in the fake server; every other people endpoint 404s.
    const results = await syncGroup(deps(), "people");
    expect(results).toHaveLength(19);
    expect(results.find((r) => r.entity === "Students")?.status).toBe("success");
    expect(results.find((r) => r.entity === "Staff")?.status).toBe("success");
    expect(results.filter((r) => r.status === "failed").length).toBe(17);
    expect(await lastSuccessfulSync(db)).toBeInstanceOf(Date);
  });

  describe("users", () => {
    beforeEach(async () => {
      await syncEntity(deps(), def("Staff"));
    });

    it("links a first login to the Bromcom staff record by email, whatever the column is called", async () => {
      const u = await upsertUserOnLogin(db, { email: "n.beridze@BGA.ge", name: "Nino" }, "");
      expect(u).toMatchObject({ email: "n.beridze@bga.ge", bromcomStaffId: "501", roles: ["teacher"], active: true });
    });

    it("an unmatched @bga.ge user signs in with no roles", async () => {
      const u = await upsertUserOnLogin(db, { email: "visitor@bga.ge" }, "");
      expect(u).toMatchObject({ bromcomStaffId: null, roles: [] });
    });

    it("ADMIN_EMAILS grants admin", async () => {
      const u = await upsertUserOnLogin(db, { email: "boss@bga.ge" }, "boss@bga.ge");
      expect(u.roles).toEqual(["admin"]);
    });

    it("refuses non-@bga.ge emails even if called directly", async () => {
      await expect(upsertUserOnLogin(db, { email: "x@gmail.com" }, "")).rejects.toThrow(/bga\.ge/);
    });

    it("a staff member removed from Bromcom loses access at the next sync, and regains it if re-added", async () => {
      await upsertUserOnLogin(db, { email: "g.kapanadze@bga.ge" }, "");
      data.Staff = [staff[0]];
      await syncEntity(deps(), def("Staff"));
      expect(await refreshUserAccess(db, "")).toBe(1);
      const [u] = await db.select().from(appUsers).where(eq(appUsers.email, "g.kapanadze@bga.ge"));
      expect(u.active).toBe(false);

      data.Staff = [staff[0], { ...staff[1], staffID: 777 }];
      await syncEntity(deps(), def("Staff"));
      const again = await upsertUserOnLogin(db, { email: "g.kapanadze@bga.ge" }, "");
      expect(again).toMatchObject({ active: true, bromcomStaffId: "777" });
    });

    it("roles are not duplicated on repeat logins", async () => {
      await upsertUserOnLogin(db, { email: "n.beridze@bga.ge" }, "n.beridze@bga.ge");
      await upsertUserOnLogin(db, { email: "n.beridze@bga.ge" }, "n.beridze@bga.ge");
      const roles = await db.select().from(userRoles);
      expect(roles.map((r) => r.role).sort()).toEqual(["admin", "teacher"]);
    });
  });

  it("never stores sensitive columns (bank details here), but records that Bromcom sent them", async () => {
    const r = await syncEntity(deps(), def("Staff"));
    const rows = await db.select().from(bromcomStaff);
    expect(rows.map((x) => x.id).sort()).toEqual(["501", "502"]);
    expect(JSON.stringify(rows)).not.toContain("12345678");
    for (const x of rows) expect(Object.keys(x.data).sort()).toEqual(["legalFullName", "staffID", "workEmail"]);
    const [run] = await db.select().from(syncRuns).where(eq(syncRuns.id, r.runId));
    expect(run.columns).toContain("bankAccountNumber");
  });
});

describe.skipIf(!hasTestDb)("windowed full sync of large date-based tables", () => {
  it("reads only the window and removes missing rows only inside it", async () => {
    const { freshTestDb } = await import("./helpers/db");
    const { planEntityRead } = await import("@/lib/bromcom/sync");
    const { bromcomAttendances } = await import("@/db/schema");
    const db = await freshTestDb();
    const def = findEntity("Attendances")!;
    const now = new Date("2026-12-02T10:00:00Z");
    expect(planEntityRead(def, { mode: "full", now })).toMatchObject({
      filter: "CONVERT(DATE,calendarStartDate) >= '2026-09-01' AND CONVERT(DATE,calendarStartDate) <= '2026-12-03'",
      window: { column: "calendarStartDate", from: "2026-09-01", to: "2026-12-03" },
    });
    const mark = (id: number, date: string) => ({ attendanceID: id, studentID: 1, mark: "/", calendarStartDate: `${date}T09:00:00` });
    const deps = (data: Record<string, Record<string, unknown>[]>) => ({ db, clientFactory: (logger: CallLogger) => fakeClient(data, { logger, pageSize: 2 }) });
    // Last year's mark (outside the window) was stored earlier.
    await syncEntity(deps({ Attendances: [mark(1, "2026-03-10")] }), def, { mode: "incremental", filter: "x = 1" });
    await syncEntity(deps({ Attendances: [mark(2, "2026-11-02"), mark(3, "2026-11-03"), mark(4, "2026-11-04")] }), def, { mode: "full", now });
    // Mark 3 was removed in Bromcom; the fake API returns only window rows.
    const r = await syncEntity(deps({ Attendances: [mark(2, "2026-11-02"), mark(4, "2026-11-04")] }), def, { mode: "full", now });
    expect(r).toMatchObject({ status: "success", rowsDeleted: 1 });
    const ids = (await db.select({ id: bromcomAttendances.id }).from(bromcomAttendances)).map((x) => x.id).sort();
    expect(ids).toEqual(["1", "2", "4"]);
    await db.$client.end();
  });
});
