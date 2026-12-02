import { desc, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { syncRuns } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { runSync } from "@/lib/bromcom/run";
import { AppHeader } from "@/lib/ui/AppHeader";
import { formatTbilisi } from "@/lib/ui/format";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function runPeopleSync() {
  "use server";
  await requireAdmin();
  await runSync({ group: "people" });
  revalidatePath("/admin/sync");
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

  return (
    <>
      <AppHeader name={user.name ?? ""} isAdmin />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold">Sync status</h1>
          <form action={runPeopleSync}>
            <button className="rounded-md bg-[var(--bga-navy)] px-3 py-2 text-sm text-white">Run people sync now</button>
          </form>
        </div>
        <p className="mt-1 text-sm text-gray-500">{calls} Bromcom API calls logged.</p>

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
