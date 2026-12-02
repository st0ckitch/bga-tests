/**
 * Apply SQL migrations in db/migrations. Plain JS so it runs in production without dev tools
 * (Railway runs it as the pre-deploy command). Usage: npm run db:migrate [-- <database-url>]
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

for (const f of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* file not present */
  }
}

const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const client = postgres(url, { max: 1, onnotice: () => {} });
try {
  await migrate(drizzle(client), { migrationsFolder: new URL("../db/migrations", import.meta.url).pathname });
  console.log("Migrations applied.");
} finally {
  await client.end();
}
