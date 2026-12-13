import { describeDays, periodLabel, schoolYearOf, weeksOf } from "@/lib/ai/period";
import { hasAccess } from "@/lib/ai/chat";
import { todayTbilisi } from "@/lib/auth/current";
import { coversText } from "@/lib/reports/spec";
import { accessSummary } from "@/lib/ui/access";
import { ReportsPanel } from "@/lib/ui/reports/ReportsPanel";
import { FreshnessMenu } from "@/lib/ui/shell/FreshnessMenu";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";

export const dynamic = "force-dynamic";

/** How many weeks back the weekly report can be picked from. */
const WEEKS = 16;

/** Fixed-layout PDF reports (DECISIONS.md D64): pick a student or a week and download the file. */
export default async function ReportsPage() {
  const { user, info } = await session();
  const today = todayTbilisi();
  const year = schoolYearOf(today);
  // This school year's weeks, newest first; early in September, the end of last year's too.
  const weeks = [...weeksOf(year, today), ...weeksOf(year - 1, today)]
    .filter((w, i, all) => all.findIndex((x) => x.from === w.from) === i)
    .slice(0, WEEKS)
    .map((w) => ({ monday: w.from, label: periodLabel(w, today), days: describeDays(w.from, w.to) }));

  return (
    <>
      <TopBar title="Reports" subtitle="PDF reports with a fixed layout, to print or share">
        <FreshnessMenu isAdmin={user.isAdmin} />
      </TopBar>
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        {hasAccess(info) ? (
          <ReportsPanel today={today} yearStart={`${year}-09-01`} weeks={weeks} covers={coversText(info)} />
        ) : (
          <div className="rounded-xl border border-line bg-white p-8 text-center shadow-card">
            <p className="text-[15px] font-medium text-ink">No reports yet</p>
            <p className="mt-1 text-sm text-muted">{accessSummary(info)}</p>
          </div>
        )}
        <p className="text-xs text-muted">
          Reports hold what you may see in the app and are made from its latest copy of Bromcom when you download them. Every download is recorded. You can also ask the assistant, for example
          &ldquo;Make a student brief for Nino Beridze&rdquo; or &ldquo;Give me last week&apos;s attendance report as a PDF&rdquo;.
        </p>
      </main>
    </>
  );
}
