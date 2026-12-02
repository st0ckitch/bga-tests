import { getDb } from "@/db";
import { refreshUserAccess } from "@/lib/auth/users";
import { BromcomClient, type CallLogger } from "./client";
import { loadBromcomConfig } from "./config";
import { findEntity, type SyncGroup } from "./entities";
import { syncEntity, syncGroup, type SyncMode, type SyncResult } from "./sync";

/** Production entry point used by the cron route, the admin page and `npm run sync`. */
export async function runSync(opts: { group?: SyncGroup; entity?: string; mode?: SyncMode }): Promise<{ results: SyncResult[]; usersDeactivated: number }> {
  const config = loadBromcomConfig();
  const db = getDb();
  const deps = { db, clientFactory: (logger: CallLogger) => new BromcomClient(config, { logger }) };
  const mode = opts.mode ?? "full";

  let results: SyncResult[];
  if (opts.entity) {
    const def = findEntity(opts.entity);
    if (!def) throw new Error(`Unknown entity ${opts.entity}`);
    results = [await syncEntity(deps, def, mode)];
  } else {
    results = await syncGroup(deps, opts.group ?? "people", mode);
  }

  // A staff member removed from Bromcom loses access at the next nightly sync.
  const staffOk = results.some((r) => r.entity === "Staff" && r.status === "success" && mode === "full" && !r.warning);
  const usersDeactivated = staffOk ? await refreshUserAccess(db) : 0;
  return { results, usersDeactivated };
}
