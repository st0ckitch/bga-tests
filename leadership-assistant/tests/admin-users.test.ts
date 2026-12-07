/**
 * The Users page (D61) on the fixture school: adding people, leadership roles and the scope they
 * give, manual staff links, turning access off, and the change log.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { adminChanges, appUsers, userRoles } from "@/db/schema";
import { addUser, AdminInputError, getUser, linkStaff, listUsers, recentChanges, roleOptions, saveRoles, setBlocked, staffOptions } from "@/lib/auth/admin";
import { buildScope, storedRoles } from "@/lib/auth/scope";
import { loadSessionUser, upsertUserOnLogin } from "@/lib/auth/users";
import { hasTestDb } from "./helpers/db";
import { fixtureDb } from "./helpers/fixtureDb";

const ADMIN = "boss@bga.ge";
const ENV = ADMIN;

describe.skipIf(!hasTestDb)("users and roles admin", () => {
  let db: Db;

  beforeAll(async () => {
    db = await fixtureDb();
    await upsertUserOnLogin(db, { email: ADMIN, name: "Boss" }, ENV);
  });
  afterAll(async () => {
    await db?.$client.end();
  });

  const scopeOf = async (email: string) => {
    const u = (await listUsers(db, ENV)).find((x) => x.email === email)!;
    return buildScope(db, { staffId: u.staffId, roles: await storedRoles(db, email, u.staffId) });
  };

  it("adds a person before their first sign-in, linking the staff record by email", async () => {
    await expect(addUser(db, ADMIN, "someone@gmail.com")).rejects.toThrow(AdminInputError);
    const r = await addUser(db, ADMIN, "  T.Bolkvadze@BGA.ge ");
    expect(r).toMatchObject({ created: true, linked: true });
    const u = await getUser(db, r.id, ENV);
    expect(u).toMatchObject({ email: "t.bolkvadze@bga.ge", staffId: "501", staffName: "Tamar Bolkvadze", staffCurrent: true, classesTaught: 1, active: true, roles: [] });
    expect(await addUser(db, ADMIN, "t.bolkvadze@bga.ge")).toMatchObject({ id: r.id, created: false });
    // An address no staff record has: added, not linked.
    expect(await addUser(db, ADMIN, "new.leader@bga.ge")).toMatchObject({ created: true, linked: false });
  });

  it("first sign-in keeps the roles given in advance", async () => {
    const { id } = await addUser(db, ADMIN, "e.gelashvili@bga.ge");
    await saveRoles(db, ADMIN, id, [{ role: "slt", scope: {} }]);
    const u = await upsertUserOnLogin(db, { email: "e.gelashvili@bga.ge", name: "Eka" }, ENV);
    expect(u.roles.sort()).toEqual(["slt", "teacher"]);
    expect((await scopeOf("e.gelashvili@bga.ge")).scope).toEqual({ all: true });
  });

  it("head of department: only existing subjects are kept, and the scope follows them", async () => {
    const { id } = await addUser(db, ADMIN, "new.leader@bga.ge");
    const r = await saveRoles(db, ADMIN, id, [{ role: "hod", scope: { subjectIds: ["10", "999", "10"] } }]);
    expect(r).toEqual({ added: ["hod"], removed: [], changed: [] });
    const [row] = await db.select().from(userRoles).where(eq(userRoles.userId, id));
    expect(row).toMatchObject({ role: "hod", source: "admin", scope: { subjectIds: ["10"] } });
    const s = await scopeOf("new.leader@bga.ge");
    expect(s.classes.map((c) => c.id).sort()).toEqual(["1001", "1003"]);
    expect(s.scope.all).toBeUndefined();
    if (!s.scope.all) expect(s.scope.staffIds.sort()).toEqual(["501", "503"]);
  });

  it("changes, swaps and removes roles, never touching admin or teacher", async () => {
    const { id } = await addUser(db, ADMIN, "new.leader@bga.ge");
    // Same scope again: nothing to do.
    expect(await saveRoles(db, ADMIN, id, [{ role: "hod", scope: { subjectIds: ["10"] } }])).toEqual({ added: [], removed: [], changed: [] });
    expect(await saveRoles(db, ADMIN, id, [{ role: "hod", scope: { subjectIds: ["20"] } }, { role: "head_of_section", scope: { yearGroupIds: ["9"] } }])).toEqual({
      added: ["head_of_section"],
      removed: [],
      changed: ["hod"],
    });
    const s = await scopeOf("new.leader@bga.ge");
    expect(s.yearGroups.map((y) => y.name)).toEqual(["Year 9"]);
    if (!s.scope.all) expect(s.scope.studentIds).toEqual(["104"]);
    expect(await saveRoles(db, ADMIN, id, [])).toEqual({ added: [], removed: expect.arrayContaining(["hod", "head_of_section"]), changed: [] });
    expect((await scopeOf("new.leader@bga.ge")).classes).toEqual([]);

    // Admin comes from ADMIN_EMAILS only; teacher from Bromcom.
    const boss = (await listUsers(db, ENV)).find((u) => u.email === ADMIN)!;
    await expect(saveRoles(db, ADMIN, boss.id, [{ role: "admin" as never, scope: {} }])).rejects.toThrow(AdminInputError);
    await saveRoles(db, ADMIN, boss.id, []);
    expect((await getUser(db, boss.id, ENV))!.roles.map((r) => r.role)).toEqual(["admin"]);
    const eka = (await listUsers(db, ENV)).find((u) => u.email === "e.gelashvili@bga.ge")!;
    await saveRoles(db, ADMIN, eka.id, []);
    expect((await getUser(db, eka.id, ENV))!.roles.map((r) => r.role)).toEqual(["teacher"]);
  });

  it("refuses a head of department or section with nothing to lead", async () => {
    const { id } = await addUser(db, ADMIN, "new.leader@bga.ge");
    await expect(saveRoles(db, ADMIN, id, [{ role: "hod", scope: { departmentIds: ["nope"] } }])).rejects.toThrow(/at least one department or subject/);
    await expect(saveRoles(db, ADMIN, id, [{ role: "head_of_section", scope: {} }])).rejects.toThrow(/at least one year group/);
  });

  it("links a staff record by hand, one person per record", async () => {
    const { id } = await addUser(db, ADMIN, "new.leader@bga.ge");
    await expect(linkStaff(db, ADMIN, id, "nope")).rejects.toThrow(/not in the copy/);
    await expect(linkStaff(db, ADMIN, id, "501")).rejects.toThrow(/already linked to t.bolkvadze@bga.ge/);
    await linkStaff(db, ADMIN, id, "502");
    expect(await getUser(db, id, ENV)).toMatchObject({ staffId: "502", staffName: "David Abashidze", classesTaught: 1 });
    const options = await staffOptions(db, "502");
    expect(options.find((o) => o.id === "502")).toMatchObject({ linkedTo: "new.leader@bga.ge" });
    expect(options.some((o) => o.id === "509")).toBe(false); // left the school
  });

  it("turns access off and on; sign-in never turns it back on", async () => {
    const tamar = (await listUsers(db, ENV)).find((u) => u.email === "t.bolkvadze@bga.ge")!;
    await setBlocked(db, ADMIN, tamar.id, true, ENV);
    expect((await loadSessionUser(db, tamar.id))!.active).toBe(false);
    expect((await upsertUserOnLogin(db, { email: "t.bolkvadze@bga.ge" }, ENV)).active).toBe(false);
    expect(await getUser(db, tamar.id, ENV)).toMatchObject({ active: false, blockedBy: ADMIN });
    await setBlocked(db, ADMIN, tamar.id, false, ENV);
    expect((await loadSessionUser(db, tamar.id))!.active).toBe(true);

    const boss = (await listUsers(db, ENV)).find((u) => u.email === ADMIN)!;
    await expect(setBlocked(db, ADMIN, boss.id, true, ENV)).rejects.toThrow(/your own access/);
    await expect(setBlocked(db, "other.admin@bga.ge", boss.id, true, ENV)).rejects.toThrow(/ADMIN_EMAILS/);
  });

  it("logs every change, newest first", async () => {
    const all = await recentChanges(db, { limit: 100 });
    expect(all.every((c) => c.adminEmail === ADMIN)).toBe(true);
    const leader = await recentChanges(db, { userEmail: "NEW.leader@bga.ge" });
    expect(leader.map((c) => c.action)).toEqual(["link", "revoke", "revoke", "grant", "change_scope", "grant", "add_user"]);
    expect(leader.find((c) => c.action === "change_scope")!.detail).toEqual({ role: "hod", from: { subjectIds: ["10"] }, to: { subjectIds: ["20"] } });
    const n = (await db.select().from(adminChanges)).filter((c) => c.action === "block" || c.action === "unblock").length;
    expect(n).toBe(2);
    expect((await db.select().from(adminChanges).where(eq(adminChanges.userEmail, "someone@gmail.com"))).length).toBe(0);
  });

  it("lists the options for heads of department and section", async () => {
    const o = await roleOptions(db);
    expect(o.subjects.map((s) => s.name)).toEqual(["English", "Mathematics"]);
    expect(o.yearGroups.map((y) => y.name)).toEqual(["Year 8", "Year 9"]);
    expect((await db.select().from(appUsers)).length).toBe(4);
  });
});
