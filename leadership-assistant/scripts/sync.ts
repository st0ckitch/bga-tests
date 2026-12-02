/** npm run sync -- [group|Entity] [--incremental]   e.g. `npm run sync -- people`, `npm run sync -- Students` */
import "dotenv/config";
import { getDb } from "../db";
import { isSyncGroup } from "../lib/bromcom/entities";
import { runSync } from "../lib/bromcom/run";

const arg = process.argv[2] ?? "people";
const mode = process.argv.includes("--incremental") ? "incremental" : "full";
const out = await runSync(isSyncGroup(arg) ? { group: arg, mode } : { entity: arg, mode });
console.table(out.results.map((r) => ({ entity: r.entity, status: r.status, rows: r.rowsFetched, deleted: r.rowsDeleted, key: r.keyFields?.join("+") ?? "", note: r.error ?? r.warning ?? "" })));
console.log("Model:", out.transform.filter((t) => t.status !== "not_mapped").map((t) => `${t.target}=${t.status === "built" ? t.rows : "FAILED " + t.error}`).join(", ") || "-");
console.log(`Users deactivated: ${out.usersDeactivated}`);
await getDb().$client.end();
process.exit(out.results.some((r) => r.status === "failed") ? 1 : 0);
