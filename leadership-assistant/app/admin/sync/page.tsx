import { desc, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { syncJobs, syncRuns } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { startFullSyncNow } from "@/lib/bromcom/run";
import { modelTableNames } from "@/lib/bromcom/transform";
import { AppHeader } from "@/lib/ui/AppHeader";
import { formatTbilisi } from "@/lib/ui/format";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function runFullSync() {
  "use server";
  await requireAdmin();
  await startFullSyncNow();
  revalidatePath("/admin/sync");
}

async function modelCounts(db: ReturnType<typeof getDb>) {
  const names = modelTableNames();
  const parts = names.map((n) => `select '${n}' as name, count(*)::int as n from school.${n}`).join(" union all ");
  return (await db.execute(sql.raw(parts))) as unknown as { name: string; n: number }[];
}

export default async function SyncStatusPage() {
  const user = await requireAdmin();
  const db = getDb();
  // Latest run per entity.
  const latest = await db
    .selectDistinctOn([syncRuns.entity])
    .from(syncRuns)
    .orderBy(syncRuns.entity, desc(syncRuns.startedAt));
  const recent = await db.select().from(syncRuns).orderBy(desc(syncRuns.startedAt)).limit(30);
  const [{ calls }] = await db.select({ calls: sql<number>`count(*)::int` }).from(sql`bromcom_call_log`);
  const jobs = await db.select().from(syncJobs).orderBy(desc(syncJobs.startedAt)).limit(10);
  const counts = await modelCounts(db);

  return (
    <>
      <AppHeader name={user.name ?? ""} isAdmin />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold">Sync status</h1>
          <form action={runFullSync}>
            <button className="rounded-md bg-[var(--bga-navy)] px-3 py-2 text-sm text-white">Run full sync now</button>
          </form>
        </div>
        <p className="mt-1 text-sm text-gray-500">
          {calls} Bromcom API calls logged. A full sync runs in the background; reload this page to see progress. Scheduled syncs:
          nightly 03:00, attendance every 30 min and cover hourly in school hours, marks and behaviour every 2 hours.
        </p>

        <h2 className="mt-6 font-medium">Recent jobs</h2>
        <ul className="mt-2 space-y-1 text-sm text-gray-700">
          {jobs.map((j) => (
            <li key={j.id}>
              {j.job}: <span className={j.status === "failed" ? "text-red-700" : j.status === "success" ? "text-green-700" : ""}>{j.status}</span>, started{" "}
              {formatTbilisi(j.startedAt)}
              {j.finishedAt ? `, finished ${formatTbilisi(j.finishedAt)}` : ""}
            </li>
          ))}
          {!jobs.length && <li className="text-gray-500">No scheduled job has run yet.</li>}
        </ul>

        <h2 className="mt-6 font-medium">Data model (rows)</h2>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-700">
          {counts.map((c) => (
            <span key={c.name}>
              {c.name}: <span className="tabular-nums">{c.n}</span>
            </span>
          ))}
        </p>

        <h2 className="mt-6 font-medium">Latest run per entity</h2>
        <div className="mt-2 overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="px-3 py-2">Entity</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Rows</th>
                <th className="px-3 py-2 text-right">Deleted</th>
                <th className="px-3 py-2">Key</th>
                <th className="px-3 py-2">Columns</th>
                <th className="px-3 py-2">Finished</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody>
              {latest.map((r) => (
                <tr key={r.id} className="border-t border-gray-100 align-top">
                  <td className="px-3 py-2 font-medium">{r.entity}</td>
                  <td className={`px-3 py-2 ${r.status === "failed" ? "text-red-700" : r.status === "success" ? "text-green-700" : ""}`}>{r.status}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.rowsFetched}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.rowsDeleted}</td>
                  <td className="px-3 py-2 font-mono text-xs">{r.keyFields?.join(" + ") ?? "-"}</td>
                  <td className="px-3 py-2">
                    {r.columns?.length ? (
                      <details>
                        <summary className="cursor-pointer">{r.columns.length}</summary>
                        <p className="mt-1 max-w-xs font-mono text-xs break-words">{r.columns.join(", ")}</p>
                      </details>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatTbilisi(r.finishedAt)}</td>
                  <td className="px-3 py-2 text-xs text-gray-600">{r.error ?? r.warning ?? ""}</td>
                </tr>
              ))}
              {!latest.length && (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-gray-500">No sync has run yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <h2 className="mt-8 font-medium">Recent runs</h2>
        <ul className="mt-2 space-y-1 text-sm text-gray-700">
          {recent.map((r) => (
            <li key={r.id}>
              #{r.id} {r.entity} ({r.mode}, school {r.schoolId}) - {r.status}, {r.rowsFetched} rows, {formatTbilisi(r.startedAt)}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
