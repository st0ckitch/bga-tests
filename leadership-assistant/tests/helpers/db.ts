import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "@/db";

export const TEST_DB_URL = process.env.DATABASE_URL_TEST;
export const hasTestDb = !!TEST_DB_URL;

/** Fresh schema for each test file. Refuses to run against anything not named *test*. */
export async function freshTestDb(): Promise<Db> {
  if (!TEST_DB_URL || !/test/i.test(new URL(TEST_DB_URL).pathname)) {
    throw new Error("DATABASE_URL_TEST must point to a database whose name contains 'test'");
  }
  const db = createDb(TEST_DB_URL);
  await db.execute(sql`drop schema if exists public cascade`);
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema if exists school cascade`);
  await db.execute(sql`drop schema if exists scoped cascade`);
  await db.execute(sql`drop schema if exists scope_ctl cascade`);
  await db.execute(sql`create schema public`);
  await migrate(db, { migrationsFolder: "db/migrations" });
  return db;
}
