/** Suggested questions on the home screen, by role (spec section 2). */
import type { Role } from "@/db/schema";

const BY_ROLE: Partial<Record<Role, string[]>> = {
  teacher: [
    "What do I teach today?",
    "Who is absent from my next class?",
    "Show attendance for my classes this month",
    "Who was late 3 or more times this month?",
    "Who has no mark for the last summative?",
    "Who in my classes is close to the 30% absence limit?",
  ],
  tutor: ["Show attendance for my tutor group this week", "Who in my tutor group has 3 or more negative behaviour events this month?"],
  hod: [
    "Department overview this month: attendance and behaviour by class",
    "Which teachers have not entered Summative 1 marks?",
    "Which lessons last week have no register?",
    "Which students in my subjects are at risk?",
    "Which marksheets are not ready for sign-off?",
  ],
  head_of_section: ["Attendance by year group in my section this month", "Students at risk in my section this month"],
  slt: [
    "Whole-school attendance by year group this month",
    "Attendance by week this school year as a chart",
    "Behaviour by year group this month",
    "Register completion by teacher last week",
    "Cover lessons this week",
    "Which students are over the 30% absence limit this month?",
  ],
};
BY_ROLE.principal = BY_ROLE.slt;
BY_ROLE.admin = BY_ROLE.slt;

export function suggestionsFor(roles: Role[]): string[] {
  const out: string[] = [];
  for (const r of ["admin", "principal", "slt", "head_of_section", "hod", "tutor", "teacher"] as Role[]) {
    if (roles.includes(r)) for (const q of BY_ROLE[r] ?? []) if (!out.includes(q)) out.push(q);
  }
  out.push("ვინ აკლდა დღეს გაკვეთილებს?");
  return out.slice(0, 7);
}
