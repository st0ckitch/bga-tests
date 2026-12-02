/**
 * Read the real column list of an endpoint on the sandbox before modelling it.
 * npm run bromcom:inspect -- Students [--rows 3]
 */
import "dotenv/config";
import { createBromcomClient } from "../lib/bromcom";
import { columnsOf, detectKeyFields } from "../lib/bromcom/keys";
import { findEntity } from "../lib/bromcom/entities";

const entity = process.argv[2];
if (!entity) {
  console.error("Usage: npm run bromcom:inspect -- <Entity> [--rows N]");
  process.exit(1);
}
const n = Number(process.argv[process.argv.indexOf("--rows") + 1]) || 3;
const client = createBromcomClient((e) => console.error(`[bromcom] ${e.endpoint} rows=${e.rows} ${e.durationMs}ms status=${e.status}`));
const rows = await client.getAll(entity, { pageSize: 500, maxPages: 1 });
const cols = columnsOf(rows);
console.log(`${entity}: ${rows.length} rows in first page, ${cols.length} columns`);
console.log("Columns:", cols.join(", "));
console.log("Detected key:", detectKeyFields(rows, findEntity(entity)?.singular ?? entity)?.join(" + ") ?? "none");
console.log(JSON.stringify(rows.slice(0, n), null, 2));
