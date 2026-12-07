/** Plain words for roles with their scope and for logged changes on the Users page (D61). */
import type { AdminChange, RoleOptions } from "@/lib/auth/admin";
import { ROLE_LABELS } from "./roles";

type Named = { id: string; name: string }[];
const names = (ids: unknown, list: Named): string[] => (Array.isArray(ids) ? ids.map((i) => list.find((x) => x.id === String(i))?.name ?? `#${i}`) : []);

/** "Mathematics, English" for a head of department; "Year 9" for a head of section; "" otherwise. */
export function scopeText(role: string, scope: Record<string, unknown>, o: RoleOptions): string {
  if (role === "hod") return [...names(scope.departmentIds, o.departments), ...names(scope.subjectIds, o.subjects)].join(", ");
  if (role === "head_of_section") return names(scope.yearGroupIds, o.yearGroups).join(", ");
  return "";
}

/** "Head of department (Mathematics)" */
export function roleText(role: string, scope: Record<string, unknown>, o: RoleOptions): string {
  const s = scopeText(role, scope, o);
  return `${ROLE_LABELS[role] ?? role}${s ? ` (${s})` : ""}`;
}

export function describeChange(c: AdminChange, o: RoleOptions): string {
  const d = c.detail;
  const role = String(d.role ?? "");
  switch (c.action) {
    case "add_user":
      return d.staffId ? "Added and linked to their staff record" : "Added";
    case "grant":
      return `Gave ${roleText(role, (d.scope ?? {}) as Record<string, unknown>, o)}`;
    case "revoke":
      return `Took away ${ROLE_LABELS[role] ?? role}`;
    case "change_scope":
      return `Changed ${ROLE_LABELS[role] ?? role} to ${scopeText(role, (d.to ?? {}) as Record<string, unknown>, o) || "nothing"}`;
    case "link":
      return `Linked to ${d.staffName ?? `staff record ${String(d.to)}`}`;
    case "block":
      return "Turned access off";
    case "unblock":
      return "Turned access back on";
    default:
      return c.action;
  }
}
