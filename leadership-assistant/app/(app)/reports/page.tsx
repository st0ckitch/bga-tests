import { hasAccess } from "@/lib/ai/chat";
import { getDb } from "@/db";
import { todayTbilisi } from "@/lib/auth/current";
import { dataCoverage } from "@/lib/data/coverage";
import { reportPeriods } from "@/lib/reports/periods";
import { coversText } from "@/lib/reports/spec";
import { accessSummary } from "@/lib/ui/access";
import { ReportsPanel } from "@/lib/ui/reports/ReportsPanel";
import { FreshnessMenu } from "@/lib/ui/shell/FreshnessMenu";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";

export const dynamic = "force-dynamic";

/** Fixed-layout PDF reports (DECISIONS.md D64 to D66): pick a student or a period and download the file. */
export default async function ReportsPage() {
  const { user, info } = await session();
  const today = todayTbilisi();
  // Every school year the chat's period picker offers; the copy's dates mark the ones without attendance data.
  const c = await dataCoverage(getDb());

  return (
    <>
      <TopBar title="Reports" subtitle="PDF reports with a fixed layout, to print or share">
        <FreshnessMenu isAdmin={user.isAdmin} />
      </TopBar>
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        {hasAccess(info) ? (
          <ReportsPanel today={today} periods={reportPeriods(today, c)} covers={coversText(info)} lesson={c.lesson} session={c.session} />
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
