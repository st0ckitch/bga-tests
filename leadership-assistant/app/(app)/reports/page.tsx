import { describeDays, periodLabel, schoolYearLabel, schoolYearOf, weeksOf } from "@/lib/ai/period";
import { hasAccess } from "@/lib/ai/chat";
import { getDb } from "@/db";
import { todayTbilisi } from "@/lib/auth/current";
import { dataCoverage } from "@/lib/data/coverage";
import { coversText, semesters } from "@/lib/reports/spec";
import { accessSummary } from "@/lib/ui/access";
import { ReportsPanel, type Choice } from "@/lib/ui/reports/ReportsPanel";
import { FreshnessMenu } from "@/lib/ui/shell/FreshnessMenu";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";

export const dynamic = "force-dynamic";

/** Fixed-layout PDF reports (DECISIONS.md D64, D65): pick a student or a period and download the file. */
export default async function ReportsPage() {
  const { user, info } = await session();
  const today = todayTbilisi();
  const year = schoolYearOf(today);
  // School years from the first one the copy has attendance for (lesson registers or AM/PM registration).
  const c = await dataCoverage(getDb());
  const first = [c.lesson?.from, c.session?.from].filter((d): d is string => !!d).sort()[0];
  const firstYear = Math.min(year, first ? schoolYearOf(first) : year);
  const starts = Array.from({ length: year - firstYear + 1 }, (_, i) => year - i);

  const years: Choice[] = starts.map((y) => ({ label: y === year ? `This school year (${schoolYearLabel(y)})` : `School year ${schoolYearLabel(y)}`, from: `${y}-09-01`, to: `${y + 1}-08-31` }));
  const halves: Choice[] = starts.flatMap((y) => semesters(y).reverse()).filter((s) => s.from <= today).map((s) => ({ label: `${s.label} (${describeDays(s.from, s.to)})`, from: s.from, to: s.to }));
  const weeks: Choice[] = starts.flatMap((y) => weeksOf(y, today)).filter((w, i, all) => all.findIndex((x) => x.from === w.from) === i).map((w) => {
    const label = periodLabel(w, today);
    const days = describeDays(w.from, w.to);
    return { label: label.startsWith("Week of") ? days : `${label} (${days})`, from: w.from, to: w.to };
  });

  return (
    <>
      <TopBar title="Reports" subtitle="PDF reports with a fixed layout, to print or share">
        <FreshnessMenu isAdmin={user.isAdmin} />
      </TopBar>
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        {hasAccess(info) ? (
          <ReportsPanel today={today} earliest={`${firstYear}-09-01`} years={years} semesters={halves} weeks={weeks} covers={coversText(info)} lessonsFrom={c.lesson?.from ?? null} />
        ) : (
          <div className="rounded-xl border border-line bg-white p-8 text-center shadow-card">
            <p className="text-[15px] font-medium text-ink">No reports yet</p>
            <p className="mt-1 text-sm text-muted">{accessSummary(info)}</p>
          </div>
        )}
        <p className="text-xs text-muted">
          Reports hold what you may see in the app and are made from its latest copy of Bromcom when you download them. Every download is recorded. You can also ask the assistant, for example
          &ldquo;Make a student brief for Nino Beridze&rdquo; or &ldquo;Attendance report for semester 1 as a PDF&rdquo;.
        </p>
      </main>
    </>
  );
}
