import type { ScopeInfo } from "@/lib/auth/scope";

/**
 * One plain sentence on what the person can see, for the empty chat screen and the Overview, or
 * about someone else on the Users page ("they").
 */
export function accessSummary(info: ScopeInfo, person: "you" | "they" = "you"): string {
  const you = person === "you";
  if (info.scope.all) return you ? "You can see the whole school." : "They can see the whole school.";
  const parts: string[] = [];
  if (info.classes.length) parts.push(`${info.classes.length} ${info.classes.length === 1 ? "class" : "classes"} ${you ? "you teach" : "they teach or lead"}`);
  if (info.tutorGroups.length) parts.push(`tutor group ${info.tutorGroups.map((t) => t.name).join(", ")}`);
  if (info.subjects.length) parts.push(`the ${info.subjects.map((s) => s.name).join(", ")} department`);
  if (info.yearGroups.length) parts.push(`${info.yearGroups.map((y) => y.name).join(", ")} as head of section`);
  if (!parts.length)
    return you
      ? "Your account is not linked to any classes yet, so there is no data to show. Please tell the admin."
      : "Nothing yet: no classes or tutor group in Bromcom and no leadership role, so every answer is \"no access\".";
  return `${you ? "You" : "They"} can see: ${parts.join("; ")}.`;
}
