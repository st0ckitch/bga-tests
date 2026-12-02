import "dotenv/config";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "../db";

const url = process.argv[2] ?? process.env.DATABASE_URL ?? "";
const db = createDb(url);
await migrate(db, { migrationsFolder: "db/migrations" });
console.log("Migrations applied.");
await db.$client.end();
