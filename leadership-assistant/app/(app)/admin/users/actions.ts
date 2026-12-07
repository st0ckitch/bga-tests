"use server";

/** Server actions for the Users page (D61). Each one checks admin again; changes are logged in lib/auth/admin. */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { addUser, AdminInputError, linkStaff, saveRoles, setBlocked, type RoleGrant } from "@/lib/auth/admin";
import { currentUser, VIEW_AS_COOKIE } from "@/lib/auth/current";

/** The admin making the change. Both the session and the database must say admin. */
async function actor(): Promise<string> {
  await requireAdmin();
  const me = await currentUser();
  if (!me?.isAdmin) redirect("/");
  return me.email;
}

function to(path: string, params: Record<string, string> = {}): never {
  const q = new URLSearchParams(params).toString();
  redirect(q ? `${path}?${q}` : path);
}

/** Runs a change and returns to the page with ?saved= or ?error= (only for AdminInputError; anything else is a real fault). */
async function change(path: string, fn: () => Promise<string>): Promise<never> {
  let message: string;
  try {
    message = await fn();
  } catch (e) {
    if (e instanceof AdminInputError) to(path, { error: e.message });
    throw e;
  }
  revalidatePath("/admin/users", "layout");
  to(path, { saved: message });
}

const userIdOf = (form: FormData): number => {
  const id = Number(form.get("userId"));
  if (!Number.isInteger(id) || id <= 0) throw new AdminInputError("That person is not in the app.");
  return id;
};

const list = (form: FormData, key: string): string[] => form.getAll(key).map(String).filter(Boolean);

/** The person's page, or the list when the form names nobody. */
const pageOf = (form: FormData): string => {
  const id = Number(form.get("userId"));
  return Number.isInteger(id) && id > 0 ? `/admin/users/${id}` : "/admin/users";
};

export async function addUserAction(form: FormData): Promise<void> {
  const me = await actor();
  let result: Awaited<ReturnType<typeof addUser>>;
  try {
    result = await addUser(getDb(), me, String(form.get("email") ?? ""));
  } catch (e) {
    if (e instanceof AdminInputError) to("/admin/users", { error: e.message });
    throw e;
  }
  revalidatePath("/admin/users", "layout");
  to(`/admin/users/${result.id}`, {
    saved: !result.created
      ? "Already in the app."
      : result.linked
        ? "Added and linked to their Bromcom staff record. Give them a role below if they need more than their own classes."
        : "Added. No Bromcom staff record has this address, so link one below if they teach or tutor.",
  });
}

export async function saveRolesAction(form: FormData): Promise<void> {
  const me = await actor();
  await change(pageOf(form), async () => {
    const grants: RoleGrant[] = [];
    if (form.get("principal") === "on") grants.push({ role: "principal", scope: {} });
    if (form.get("slt") === "on") grants.push({ role: "slt", scope: {} });
    const yearGroupIds = list(form, "yearGroupIds");
    if (yearGroupIds.length) grants.push({ role: "head_of_section", scope: { yearGroupIds } });
    const departmentIds = list(form, "departmentIds");
    const subjectIds = list(form, "subjectIds");
    if (departmentIds.length || subjectIds.length) grants.push({ role: "hod", scope: { departmentIds, subjectIds } });
    const r = await saveRoles(getDb(), me, userIdOf(form), grants);
    const n = r.added.length + r.removed.length + r.changed.length;
    return n ? "Roles saved. The new access applies from their next question." : "No changes to save.";
  });
}

export async function linkStaffAction(form: FormData): Promise<void> {
  const me = await actor();
  await change(pageOf(form), async () => {
    const staffId = String(form.get("staffId") ?? "");
    if (!staffId) throw new AdminInputError("Pick a staff record to link.");
    await linkStaff(getDb(), me, userIdOf(form), staffId);
    return "Linked. Their classes and tutor group now come from this staff record.";
  });
}

export async function setBlockedAction(form: FormData): Promise<void> {
  const me = await actor();
  const blocked = form.get("blocked") === "1";
  await change(pageOf(form), async () => {
    await setBlocked(getDb(), me, userIdOf(form), blocked);
    return blocked ? "Access turned off. They are signed out within five minutes and cannot sign in again." : "Access turned back on.";
  });
}

/** Open the Assistant as this staff member sees it (the same cookie as the Assistant's View as list). */
export async function viewAsAction(form: FormData): Promise<void> {
  await actor();
  const staffId = String(form.get("staffId") ?? "");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(staffId)) to("/admin/users");
  (await cookies()).set(VIEW_AS_COOKIE, staffId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 3600, path: "/" });
  revalidatePath("/", "layout");
  to("/");
}
