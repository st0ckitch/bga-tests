/** Human names for roles, for the sidebar and the login page. */
const LABELS: Record<string, string> = {
  admin: "Administrator",
  principal: "Principal",
  slt: "Senior leadership",
  head_of_section: "Head of section",
  hod: "Head of department",
  tutor: "Tutor",
  teacher: "Teacher",
};
const ORDER = ["admin", "principal", "slt", "head_of_section", "hod", "tutor", "teacher"];

export function roleLabel(roles: string[]): string {
  const sorted = [...new Set(roles)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  if (!sorted.length) return "No role yet";
  return sorted.map((r) => LABELS[r] ?? r).join(" · ");
}
