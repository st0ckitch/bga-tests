/**
 * The person asking, for API routes and pages: signed-in user (or the preview admin), their stored
 * roles, and an optional "view as" staff member (admins only; spec section 6 admin page).
 */
import { cookies } from "next/headers";
import { getDb } from "@/db";
import type { Role } from "@/db/schema";
import { tbilisiParts } from "@/lib/bromcom/schedule";
import { auth } from ".";
import { isPreviewMode, PREVIEW_USER } from "./preview";
import { buildScope, storedRoles, type ScopeInfo } from "./scope";
import { loadSessionUser } from "./users";

export const VIEW_AS_COOKIE = "bga_view_as";

export interface CurrentUser {
  email: string;
  name: string | null;
  staffId: string | null;
  roles: Role[];
  isAdmin: boolean;
  /** Staff id being viewed as (admin testing), or null. */
  viewAs: string | null;
}

export async function currentUser(): Promise<CurrentUser | null> {
  let user: CurrentUser;
  if (isPreviewMode()) {
    user = { email: PREVIEW_USER.email, name: PREVIEW_USER.name, staffId: null, roles: PREVIEW_USER.roles, isAdmin: true, viewAs: null };
  } else {
    const session = await auth();
    if (!session?.user?.uid) return null;
    const u = await loadSessionUser(getDb(), session.user.uid);
    if (!u || !u.active) return null;
    user = { email: u.email, name: u.name, staffId: u.bromcomStaffId, roles: u.roles, isAdmin: u.roles.includes("admin"), viewAs: null };
  }
  if (user.isAdmin) {
    const v = (await cookies()).get(VIEW_AS_COOKIE)?.value;
    if (v && /^[A-Za-z0-9_-]{1,40}$/.test(v)) user.viewAs = v;
  }
  return user;
}

/** Scope for the current user, or for the staff member an admin is viewing as. */
export async function scopeFor(user: CurrentUser): Promise<ScopeInfo> {
  const db = getDb();
  if (user.viewAs) {
    // Viewing as someone: their data-derived roles plus any roles stored for their account. Never admin.
    const roles = (await storedRoles(db, null, user.viewAs)).filter((r) => r.role !== "admin");
    return buildScope(db, { staffId: user.viewAs, roles });
  }
  if (isPreviewMode()) return buildScope(db, { staffId: null, roles: [{ role: "admin", scope: {} }] });
  return buildScope(db, { staffId: user.staffId, roles: await storedRoles(db, user.email, user.staffId) });
}

export function todayTbilisi(now = new Date()): string {
  const p = tbilisiParts(now);
  return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
