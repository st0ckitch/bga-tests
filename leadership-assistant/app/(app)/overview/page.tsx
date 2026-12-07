import Link from "next/link";
import { getDb } from "@/db";
import { todayTbilisi } from "@/lib/auth/current";
import { overview } from "@/lib/overview";
import { accessSummary } from "@/lib/ui/access";
import { Card } from "@/lib/ui/Card";
import { DataChart } from "@/lib/ui/chat/DataChart";
import { TableGrid } from "@/lib/ui/chat/DataTable";
import { describeRange, lastDays, thisMonth } from "@/lib/ui/dates";
import { IconArrowRight, IconUsers } from "@/lib/ui/icons";
import { FreshnessMenu } from "@/lib/ui/shell/FreshnessMenu";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";
import { StatTile } from "@/lib/ui/StatTile";

export const dynamic = "force-dynamic";

/** Typed rows for the generic table grid. */
const asRows = <T extends object>(rows: T[]) => rows as unknown as Record<string, unknown>[];

function AskLink({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <Link href={`/?q=${encodeURIComponent(q)}`} className="inline-flex items-center gap-1 font-medium text-navy-700 hover:underline">
      {children} <IconArrowRight size={12} />
    </Link>
  );
}

export default async function OverviewPage() {
  const { user, info } = await session();
  const today = todayTbilisi();
  const data = await overview(getDb(), info, today);
  const month = describeRange(thisMonth(today));
  const nothing = !info.scope.all && !info.classes.length && !info.tutorGroups.length && !info.subjects.length && !info.yearGroups.length;
  const breakdownKey = data.breakdown.by === "year group" ? "yearGroup" : "class";

  return (
    <>
      <TopBar title="Overview" subtitle={accessSummary(info)}>
        <FreshnessMenu isAdmin={user.isAdmin} />
      </TopBar>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {nothing ? (
          <div className="rounded-xl border border-line bg-white p-8 text-center shadow-card">
            <p className="text-[15px] font-medium text-ink">Nothing to show yet</p>
            <p className="mt-1 text-sm text-muted">{accessSummary(info)}</p>
          </div>
        ) : (
          <>
            <section aria-label="Headline numbers" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {data.tiles.map((t) => (
                <StatTile key={t.key} tile={t} />
              ))}
            </section>

            <section className="grid gap-4 lg:grid-cols-2" aria-label="Charts">
              <Card
                title="Attendance by week"
                subtitle={
                  data.registersYear
                    ? `This school year, % of lesson marks present or late. Only ${data.registersYear.pct}% of lessons (${data.registersYear.withRegister.toLocaleString("en-GB")} of ${data.registersYear.lessons.toLocaleString("en-GB")}) have a register in Bromcom, so this covers those lessons only.`
                    : "This school year, % of lesson marks present or late"
                }
                flush
              >
                {data.weekly.length > 1 ? (
                  <DataChart title="Attendance by week" chart="line" x="week" y={["attendancePct"]} rows={data.weekly} embedded />
                ) : (
                  <p className="p-6 text-center text-sm text-muted">Not enough weeks yet to draw a line.</p>
                )}
              </Card>
              <Card title={`Attendance by ${data.breakdown.by}`} subtitle={`${month}, highest first`} flush>
                {data.breakdown.rows.length ? (
                  <DataChart
                    title={`Attendance by ${data.breakdown.by}`}
                    chart="bar"
                    x={breakdownKey}
                    y={["attendancePct"]}
                    rows={data.breakdown.rows.map((r) => ({ [breakdownKey]: r.label, attendancePct: r.attendancePct, lessons: r.lessons }))}
                    embedded
                  />
                ) : (
                  <p className="p-6 text-center text-sm text-muted">No lesson marks this month yet.</p>
                )}
              </Card>
            </section>

            <section className="grid gap-4 lg:grid-cols-2" aria-label="Needs attention">
              <Card title="Over the 30% absence limit" subtitle={`${month}, per student and class`} flush action={<AskLink q="Which students are over the 30% absence limit this month?">Full list</AskLink>}>
                {data.overLimit.length ? (
                  <TableGrid columns={["studentName", "className", "absencePct", "absent", "lessons"]} rows={asRows(data.overLimit)} maxHeight={320} />
                ) : (
                  <p className="p-6 text-center text-sm text-muted">Nobody is over the limit this month.</p>
                )}
              </Card>
              <Card title="Lessons without a register" subtitle={`${describeRange(lastDays(today, 7))}, latest first`} flush action={<AskLink q="Which lessons in the last 7 days have no register?">Full list</AskLink>}>
                {data.missingRegisters.length ? (
                  <TableGrid columns={["lessonDate", "period", "className", "teacherName"]} rows={asRows(data.missingRegisters)} maxHeight={320} />
                ) : (
                  <p className="p-6 text-center text-sm text-muted">Every lesson so far has a register.</p>
                )}
              </Card>
            </section>

            <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-line bg-white px-4 py-3 text-sm text-muted shadow-card" aria-label="Who is included">
              <span className="flex items-center gap-2 text-ink">
                <IconUsers size={16} className="text-navy-600" />
                <strong className="font-semibold">{data.counts.students.toLocaleString("en-GB")}</strong> students on roll
              </span>
              {data.counts.staff !== null && (
                <span>
                  <strong className="font-semibold text-ink">{data.counts.staff.toLocaleString("en-GB")}</strong> current staff
                </span>
              )}
              <span>
                <strong className="font-semibold text-ink">{data.counts.classes.toLocaleString("en-GB")}</strong> {data.counts.classes === 1 ? "class" : "classes"}
              </span>
              <span className="ml-auto text-xs">Numbers follow your access and come from the app&apos;s copy of Bromcom. Click a tile to ask the assistant for the detail.</span>
            </section>
          </>
        )}
      </main>
    </>
  );
}
