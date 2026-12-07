import { desc, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { syncJobs, syncRuns } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { freshnessOverview } from "@/lib/bromcom/refresh";
import { startFullSyncNow, startHistoryLoadNow } from "@/lib/bromcom/run";
import { historyJobs, historyJobYear } from "@/lib/bromcom/schedule";
import { modelTableNames } from "@/lib/bromcom/transform";
import { COVERAGE_LABELS, dataCoverage, type Coverage } from "@/lib/data/coverage";
import { bromcomSessionTotals, REGISTER_WARN_PCT, registerWeeks, share, type BromcomSessionTotal, type RegisterWeek } from "@/lib/data/registers";
import { describeDays, schoolYearLabel, schoolYearOf, schoolYearPeriod } from "@/lib/ai/period";
import { todayTbilisi } from "@/lib/auth/current";
import { Badge } from "@/lib/ui/Badge";
import { Card } from "@/lib/ui/Card";
import { ageTone, formatRelativeTbilisi, formatTbilisi, FRESH_HOURS } from "@/lib/ui/format";
import { IconAlert, IconHistory, IconPlay } from "@/lib/ui/icons";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function runFullSync() {
  "use server";
  await requireAdmin();
  await startFullSyncNow();
  revalidatePath("/admin/sync");
}

async function loadPastYears() {
  "use server";
  await requireAdmin();
  await startHistoryLoadNow();
  revalidatePath("/admin/sync");
}

interface JobRow {
  job: string;
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  detail: Record<string, unknown> | null;
}

/** Rows loaded per entity from a job's detail, e.g. "Attendances 181,204; StaffCovers 0". */
function jobRows(j: JobRow | undefined): string {
  const results = (j?.detail?.results ?? []) as { entity: string; status: string; rows: number; note?: string }[];
  if (!results.length) return "";
  return results.map((r) => `${r.entity} ${r.status === "success" ? r.rows.toLocaleString("en-GB") : r.status}`).join("; ");
}

function coverageText(c: Coverage): string {
  return (Object.keys(COVERAGE_LABELS) as (keyof Coverage)[])
    .map((a) => `${COVERAGE_LABELS[a]}: ${c[a] ? describeDays(c[a]!.from, c[a]!.to) : "none"}`)
    .join(" · ");
}

async function modelCounts(db: ReturnType<typeof getDb>) {
  const names = modelTableNames();
  const parts = names.map((n) => `select '${n}' as name, count(*)::int as n from school.${n}`).join(" union all ");
  return (await db.execute(sql.raw(parts))) as unknown as { name: string; n: number }[];
}

const DOT = { fresh: "bg-emerald-500", ageing: "bg-amber-400", stale: "bg-red-500", never: "bg-gray-300" };

function TimeTile({ label, at, note, now, area }: { label: string; at: Date | null; note: string; now: Date; area: string }) {
  const tone = ageTone(at, now, FRESH_HOURS[area], area === "full" ? 48 : 24);
  return (
    <div className="rounded-xl border border-line bg-white p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12.5px] font-medium text-muted">{label}</p>
        <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden="true" title={tone} />
      </div>
      <p className="mt-2 text-[22px] font-semibold leading-none tracking-tight text-ink">{formatRelativeTbilisi(at, now)}</p>
      <p className="mt-2 line-clamp-2 text-xs leading-snug text-muted">{note}</p>
    </div>
  );
}

function duration(a: Date, b: Date | null): string {
  if (!b) return "running";
  const s = Math.round((b.getTime() - a.getTime()) / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

const th = "px-3 py-2 text-left font-medium whitespace-nowrap";
const td = "px-3 py-2 align-top";

const fmt = (v: number) => v.toLocaleString("en-GB");
const weekLabel = (monday: string) => new Date(`${monday}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** A thin single-hue meter with the share and the counts as text, so the bar is never the only carrier. */
function Meter({ part, whole }: { part: number; whole: number }) {
  if (whole <= 0) return <span className="text-muted">none expected</span>;
  const pct = share(part, whole);
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-line sm:w-24" aria-hidden="true">
        <div className="h-full rounded-full bg-navy-600" style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <span className="w-12 tabular-nums text-ink">{pct}%</span>
      <span className="hidden tabular-nums text-xs text-muted sm:inline">
        {fmt(part)} of {fmt(whole)}
      </span>
    </div>
  );
}

/** Lessons with a register and AM/PM sessions with a mark, per week this school year (D60). */
function RegistersCard({ weeks, totals, year }: { weeks: RegisterWeek[]; totals: BromcomSessionTotal[]; year: number }) {
  const sum = (k: keyof RegisterWeek) => weeks.reduce((a, w) => a + (w[k] as number), 0);
  const lessons = sum("lessons");
  const marked = sum("withRegister");
  const sessions = sum("sessionsExpected");
  const sessionMarks = sum("sessionMarks");
  const thin = (lessons > 0 && share(marked, lessons) < REGISTER_WARN_PCT) || (sessions > 0 && share(sessionMarks, sessions) < REGISTER_WARN_PCT);
  const own = (y: number) => totals.find((t) => t.startYear === y);
  const ownLine = (t: BromcomSessionTotal | undefined, label: string) =>
    t && t.possible > 0 ? `${label}: ${fmt(t.possible - t.marked)} of ${fmt(t.possible)} possible sessions have no mark (${share(t.possible - t.marked, t.possible)}%)` : null;
  const ownParts = [ownLine(own(year), `${schoolYearLabel(year)} so far`), ownLine(own(year - 1), schoolYearLabel(year - 1))].filter(Boolean);

  return (
    <Card title="Registers in Bromcom" subtitle={`${schoolYearLabel(year)} up to yesterday: lessons with a register and AM/PM sessions with a mark, newest week first`} flush>
      {thin && (
        <div className="flex gap-3 border-b border-line bg-amber-50/60 px-4 py-3 text-[13px] text-ink">
          <IconAlert size={16} className="mt-0.5 shrink-0 text-amber-600" />
          <div className="space-y-1">
            <p>
              <strong className="font-semibold">Most registers are missing.</strong> {fmt(marked)} of {fmt(lessons)} lessons have a register ({share(marked, lessons)}%), and{" "}
              {fmt(sessionMarks)} of {fmt(sessions)} AM/PM sessions have a mark ({share(sessionMarks, sessions)}%).
            </p>
            <p className="text-muted">
              Every attendance figure covers only the marked lessons and sessions, and the assistant says so in its answers.
              {ownParts.length ? ` Bromcom's own totals show the same gaps, so they are in Bromcom itself, not in this copy: ${ownParts.join("; ")}.` : ""}
            </p>
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="bg-surface text-muted">
            <tr>
              <th className={th}>Week starting</th>
              <th className={`${th} text-right`}>Days</th>
              <th className={th}>Lessons with a register</th>
              <th className={th}>AM/PM sessions with a mark</th>
            </tr>
          </thead>
          <tbody>
            {[...weeks].reverse().map((w) => (
              <tr key={w.week} className="border-t border-line">
                <td className={`${td} whitespace-nowrap font-medium text-ink`}>{weekLabel(w.week)}</td>
                <td className={`${td} text-right tabular-nums`}>{w.schoolDays}</td>
                <td className={td}>
                  <Meter part={w.withRegister} whole={w.lessons} />
                </td>
                <td className={td}>
                  <Meter part={w.sessionMarks} whole={w.sessionsExpected} />
                </td>
              </tr>
            ))}
            {!weeks.length && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-muted">
                  No timetabled lessons yet this school year.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-3 py-2 text-xs text-muted">
        Lessons count when their class has students. Expected sessions are students on roll today x 2 x school days.{!thin && ownParts.length ? ` Bromcom's own totals: ${ownParts.join("; ")}.` : ""}
      </p>
    </Card>
  );
}

export default async function SyncStatusPage() {
  const { user } = await session();
  if (!user.isAdmin) redirect("/");
  const db = getDb();
  const now = new Date();
  const latest = await db.selectDistinctOn([syncRuns.entity]).from(syncRuns).orderBy(syncRuns.entity, desc(syncRuns.startedAt));
  const recent = await db.select().from(syncRuns).orderBy(desc(syncRuns.startedAt)).limit(30);
  const [{ calls }] = await db.select({ calls: sql<number>`count(*)::int` }).from(sql`bromcom_call_log`);
  const jobs = await db.select().from(syncJobs).orderBy(desc(syncJobs.startedAt)).limit(12);
  const counts = await modelCounts(db);
  const fresh = await freshnessOverview(db);
  const running = jobs.some((j) => j.status === "running");
  const coverage = await dataCoverage(db);
  // The latest run of each past year's history load (D58).
  const history = historyJobs(now);
  const historyRuns = history.length
    ? await db.selectDistinctOn([syncJobs.job]).from(syncJobs).where(sql`${syncJobs.job} like 'history-%'`).orderBy(syncJobs.job, desc(syncJobs.startedAt))
    : [];
  const runOf = (name: string) => historyRuns.find((r) => r.job === name) as JobRow | undefined;
  // Register completeness this school year (D60).
  const today = todayTbilisi(now);
  const year = schoolYearOf(today);
  const [regWeeks, ownTotals] = await Promise.all([registerWeeks(db, { range: schoolYearPeriod(year), today }), bromcomSessionTotals(db)]);

  return (
    <>
      <TopBar title="Sync status" subtitle="Copies of Bromcom data: when each was taken and how it went">
        <form action={runFullSync}>
          <button
            type="submit"
            disabled={running}
            className="flex h-8 items-center gap-1.5 rounded-md bg-navy-900 px-3 text-xs font-medium text-white transition hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-50"
            title={running ? "A job is running; wait for it to finish" : "Copy everything from Bromcom now"}
          >
            <IconPlay size={13} /> Run full sync now
          </button>
        </form>
      </TopBar>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Copies">
          <TimeTile label="Full sync" at={fresh.full} note="People, classes, timetable; nightly at 03:00" now={now} area="full" />
          <TimeTile label="Attendance" at={fresh.areas.attendance} note="Every 30 min in school hours" now={now} area="attendance" />
          <TimeTile label="Behaviour" at={fresh.areas.behaviour} note="Every 2 hours" now={now} area="behaviour" />
          <TimeTile label="Cover" at={fresh.areas.cover} note="Hourly in school hours" now={now} area="cover" />
          <TimeTile label="Marks" at={fresh.areas.assessment} note="Every 2 hours" now={now} area="assessment" />
          <div className="rounded-xl border border-line bg-white p-4 shadow-card">
            <p className="text-[12.5px] font-medium text-muted">Bromcom API calls</p>
            <p className="mt-2 text-[22px] font-semibold leading-none tracking-tight text-ink">{calls.toLocaleString("en-GB")}</p>
            <p className="mt-2 text-xs text-muted">Logged since the start; GET only</p>
          </div>
        </section>

        <RegistersCard weeks={regWeeks} totals={ownTotals} year={year} />

        <Card title="Recent jobs" subtitle="One job runs at a time. A full sync runs in the background; reload to see progress." flush>
          <table className="w-full text-[13px]">
            <thead className="bg-surface text-muted">
              <tr>
                <th className={th}>Job</th>
                <th className={th}>Status</th>
                <th className={th}>Started</th>
                <th className={th}>Finished</th>
                <th className={th}>Took</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className="border-t border-line">
                  <td className={`${td} font-medium text-ink`}>{j.job}</td>
                  <td className={td}>
                    <Badge status={j.status} />
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{formatTbilisi(j.startedAt)}</td>
                  <td className={`${td} whitespace-nowrap`}>{j.finishedAt ? formatTbilisi(j.finishedAt) : ""}</td>
                  <td className={`${td} tabular-nums whitespace-nowrap`}>{duration(j.startedAt, j.finishedAt)}</td>
                </tr>
              ))}
              {!jobs.length && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted">
                    No scheduled job has run yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>

        <Card
          title="Past school years"
          subtitle="Attendance and cover for each year the period picker offers, loaded once from Bromcom; the nightly sync keeps only the current year fresh"
          flush
          action={
            <form action={loadPastYears}>
              <button
                type="submit"
                disabled={running}
                className="flex h-7 items-center gap-1.5 rounded-md border border-line bg-white px-2.5 text-xs font-medium text-ink transition hover:border-navy-300 disabled:cursor-not-allowed disabled:opacity-50"
                title={running ? "A job is running; wait for it to finish" : "Read every past school year from Bromcom again"}
              >
                <IconHistory size={13} /> Load past years now
              </button>
            </form>
          }
        >
          <table className="w-full text-[13px]">
            <thead className="bg-surface text-muted">
              <tr>
                <th className={th}>School year</th>
                <th className={th}>Status</th>
                <th className={th}>Rows from Bromcom</th>
                <th className={th}>Finished</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => {
                const run = runOf(h.name);
                return (
                  <tr key={h.name} className="border-t border-line">
                    <td className={`${td} font-medium text-ink`}>{historyJobYear(h.name)}</td>
                    <td className={td}>{run ? <Badge status={run.status} /> : <Badge status="neutral">Not loaded yet</Badge>}</td>
                    <td className={`${td} text-xs text-muted`}>{jobRows(run) || (run ? "" : "Loads on the next tick, one year at a time")}</td>
                    <td className={`${td} whitespace-nowrap`}>{run?.finishedAt ? formatTbilisi(run.finishedAt) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-line px-3 py-2 text-xs text-muted">Dates in the copy: {coverageText(coverage)}.</p>
        </Card>

        <Card title="Latest run per entity" subtitle="The most recent copy of each Bromcom entity" flush>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-surface text-muted">
                <tr>
                  <th className={th}>Entity</th>
                  <th className={th}>Status</th>
                  <th className={`${th} text-right`}>Rows</th>
                  <th className={`${th} text-right`}>Deleted</th>
                  <th className={th}>Key</th>
                  <th className={th}>Columns</th>
                  <th className={th}>Finished</th>
                  <th className={th}>Notes</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className={`${td} font-medium text-ink`}>{r.entity}</td>
                    <td className={td}>
                      <Badge status={r.status} />
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{r.rowsFetched.toLocaleString("en-GB")}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.rowsDeleted.toLocaleString("en-GB")}</td>
                    <td className={`${td} font-mono text-xs`}>{r.keyFields?.join(" + ") ?? ""}</td>
                    <td className={td}>
                      {r.columns?.length ? (
                        <details>
                          <summary className="cursor-pointer text-navy-700">{r.columns.length}</summary>
                          <p className="mt-1 max-w-xs font-mono text-xs break-words text-muted">{r.columns.join(", ")}</p>
                        </details>
                      ) : (
                        ""
                      )}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{formatTbilisi(r.finishedAt)}</td>
                    <td className={`${td} max-w-xs text-xs text-muted`}>{r.error ?? r.warning ?? ""}</td>
                  </tr>
                ))}
                {!latest.length && (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-muted">
                      No sync has run yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
          <Card title="Data model" subtitle="Rows in each table the assistant reads">
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
              {counts.map((c) => (
                <li key={c.name} className="flex justify-between gap-2 border-b border-line/70 py-1">
                  <span className="truncate text-muted">{c.name}</span>
                  <span className="tabular-nums text-ink">{c.n.toLocaleString("en-GB")}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Recent runs" subtitle="The last 30 entity copies" flush>
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-surface text-muted">
                  <tr>
                    <th className={th}>Entity</th>
                    <th className={th}>Mode</th>
                    <th className={th}>Status</th>
                    <th className={`${th} text-right`}>Rows</th>
                    <th className={th}>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.id} className="border-t border-line">
                      <td className={`${td} text-ink`}>{r.entity}</td>
                      <td className={td}>{r.mode}</td>
                      <td className={td}>
                        <Badge status={r.status} />
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{r.rowsFetched.toLocaleString("en-GB")}</td>
                      <td className={`${td} whitespace-nowrap`}>{formatTbilisi(r.startedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </main>
    </>
  );
}
