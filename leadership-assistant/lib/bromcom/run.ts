import { getDb } from "@/db";
import { refreshUserAccess } from "@/lib/auth/users";
import { BromcomClient, type CallLogger } from "./client";
import { loadBromcomConfig } from "./config";
import { findEntity, type SyncGroup } from "./entities";
import { claimJobNow, claimJobsNow, claimTick, runClaimedJob, summarize, type ClaimedJob } from "./jobs";
import { historyJobs, JOBS } from "./schedule";
import { ensureSchool } from "./school";
import { syncEntity, syncGroup, type SyncDeps, type SyncMode, type SyncResult } from "./sync";
import { transform, type TransformResult } from "./transform";

export function productionDeps(): SyncDeps {
  const config = loadBromcomConfig();
  return { db: getDb(), clientFactory: (logger: CallLogger) => new BromcomClient(config, { logger }) };
}

/** Manual sync of a group or one entity (admin page, `npm run sync`, /api/cron/sync). */
export async function runSync(opts: { group?: SyncGroup; entity?: string; mode?: SyncMode }): Promise<{
  results: SyncResult[];
  transform: TransformResult[];
  usersDeactivated: number;
}> {
  const deps = productionDeps();
  await ensureSchool(deps.db, deps.clientFactory(() => {}).schoolId);
  const mode = opts.mode ?? "full";
  let results: SyncResult[];
  if (opts.entity) {
    const def = findEntity(opts.entity);
    if (!def) throw new Error(`Unknown entity ${opts.entity}`);
    results = [await syncEntity(deps, def, { mode })];
  } else {
    results = await syncGroup(deps, opts.group ?? "people", { mode });
  }
  const synced = results.filter((r) => r.status === "success").map((r) => r.entity);
  const transformed = synced.length ? await transform(deps.db, { sources: synced }) : [];
  // A staff member removed from Bromcom loses access at the next full sync.
  const staffOk = results.some((r) => r.entity === "Staff" && r.status === "success" && mode === "full" && !r.warning);
  const usersDeactivated = staffOk ? await refreshUserAccess(deps.db) : 0;
  return { results, transform: transformed, usersDeactivated };
}

/**
 * Scheduled tick: claim due jobs now, run them in the background (the app is a long-running Node
 * server on Railway, so work continues after the HTTP response).
 */
export async function startTick(now = new Date()): Promise<{ started: string[]; busy?: string }> {
  const deps = productionDeps();
  const { claimed, busy } = await claimTick(deps, now);
  runInBackground(deps, claimed, now);
  return { started: claimed.map((c) => c.job.name), busy };
}

/** Admin button: start a full sync of everything now, in the background. */
export async function startFullSyncNow(): Promise<{ started: string[]; busy?: string }> {
  const deps = productionDeps();
  const nightly = JOBS.find((j) => j.name === "nightly-full")!;
  const { claimed, busy } = await claimJobNow(deps.db, { ...nightly, name: "manual-full" });
  runInBackground(deps, claimed, new Date());
  return { started: claimed.map((c) => c.job.name), busy };
}

/** Admin button: load every past school year (again) now, one after another, in the background. */
export async function startHistoryLoadNow(): Promise<{ started: string[]; busy?: string }> {
  const deps = productionDeps();
  const now = new Date();
  const { claimed, busy } = await claimJobsNow(deps.db, historyJobs(now), now);
  runInBackground(deps, claimed, now);
  return { started: claimed.map((c) => c.job.name), busy };
}

function runInBackground(deps: ReturnType<typeof productionDeps>, claimed: ClaimedJob[], now: Date) {
  void (async () => {
    for (const c of claimed) console.info(summarize(await runClaimedJob(deps, c, now)));
  })().catch((e) => console.error("[sync-job] failed", e));
}
