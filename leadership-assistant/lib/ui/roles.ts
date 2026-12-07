/** Human names for roles, for the sidebar and the login page. */
export const ROLE_LABELS: Record<string, string> = {
  admin: "Administrator",
  principal: "Principal",
  slt: "Senior leadership",
  head_of_section: "Head of section",
  hod: "Head of department",
  tutor: "Tutor",
  teacher: "Teacher",
};
export const ROLE_ORDER = ["admin", "principal", "slt", "head_of_section", "hod", "tutor", "teacher"];

export function roleLabel(roles: string[]): string {
  const sorted = [...new Set(roles)].sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b));
  if (!sorted.length) return "No role yet";
  return sorted.map((r) => ROLE_LABELS[r] ?? r).join(" · ");
}
