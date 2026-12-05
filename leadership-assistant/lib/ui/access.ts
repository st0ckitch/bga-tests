import type { ScopeInfo } from "@/lib/auth/scope";

/** One plain sentence on what the person can see, for the empty chat screen and the Overview. */
export function accessSummary(info: ScopeInfo): string {
  if (info.scope.all) return "You can see the whole school.";
  const parts: string[] = [];
  if (info.classes.length) parts.push(`${info.classes.length} ${info.classes.length === 1 ? "class" : "classes"} you teach`);
  if (info.tutorGroups.length) parts.push(`tutor group ${info.tutorGroups.map((t) => t.name).join(", ")}`);
  if (info.subjects.length) parts.push(`the ${info.subjects.map((s) => s.name).join(", ")} department`);
  if (info.yearGroups.length) parts.push(`${info.yearGroups.map((y) => y.name).join(", ")} as head of section`);
  if (!parts.length) return "Your account is not linked to any classes yet, so there is no data to show. Please tell the admin.";
  return `You can see: ${parts.join("; ")}.`;
}
